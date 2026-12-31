const lead = 650, frames = 4096, packetSize = 16+frames*4
const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms))

export function listen(speaker,track,request,active) {
  let sequence = -1
  async function poll() {
    while (active()) {
      try {
        const response = await request('/stream',{headers:{'X-Track':track,'X-Sequence':sequence}})
        const bytes = await response.arrayBuffer()
        if (!active()) return
        for (let pos=0;pos+packetSize<=bytes.byteLength;pos+=packetSize) {
          const header = new DataView(bytes,pos,16)
          sequence = header.getUint32(0,true)
          const rate = header.getUint32(4,true)
          const at = header.getFloat64(8,true)
          const ctx = speaker.ctx
          const when = speaker.audible()+(at+speaker.shift-speaker.now())/1000
          if (ctx.state!=='running' || when<ctx.currentTime || when>ctx.currentTime+2) continue
          const pcm = new Int16Array(bytes,pos+16,frames*2)
          const buffer = ctx.createBuffer(2,frames,rate)
          for (let ch=0;ch<2;ch++) {
            const data = buffer.getChannelData(ch)
            for (let i=0;i<frames;i++) data[i]=pcm[2*i+ch]/32768
          }
          const source = ctx.createBufferSource()
          source.buffer=buffer
          source.connect(speaker.input)
          source.onended=()=>{speaker.sources.delete(source);source.disconnect()}
          source.start(when)
          speaker.sources.add(source)
        }
      } catch { await wait(300) }
      await wait(55)
    }
  }
  poll()
}

// The capture context is separate so restarting the local speaker cannot interrupt guests.
export async function capture(file,speaker,request,ended) {
  const ctx = new AudioContext({sampleRate:48000})
  const video = document.getElementById('movie')
  let stream,url,audio,worklet,timer,closed=false
  function stop() {
    closed=true
    clearInterval(timer)
    stream?.getTracks().forEach(t=>t.stop())
    ctx.close().catch(()=>{})
    if (url) {
      audio.pause()
      video.pause()
      video.removeAttribute('src')
      video.load()
      video.hidden=true
      URL.revokeObjectURL(url)
    }
  }
  try {
    const resumed = ctx.resume()
    let source
    if (file) {
      url=URL.createObjectURL(file)
      audio=new Audio(url)
      source=ctx.createMediaElementSource(audio)
      video.muted=true
      video.src=url
      await new Promise((resolve,reject)=>{
        video.onloadedmetadata=resolve
        video.onerror=()=>reject(Error('Choose a browser-compatible movie with audio.'))
      })
    } else {
      stream=await navigator.mediaDevices.getDisplayMedia({
        video:true,audio:{suppressLocalAudioPlayback:true},selfBrowserSurface:'exclude'
      })
      if (!stream.getAudioTracks().length) throw Error('Select a tab and turn on Share tab audio.')
      source=ctx.createMediaStreamSource(stream)
      for (const track of stream.getTracks()) track.onended=()=>{if (!closed) ended()}
    }
    await resumed
    await ctx.audioWorklet.addModule('/pcm.js')
    worklet=new AudioWorkletNode(ctx,'sync-pcm',{channelCount:2,channelCountMode:'explicit'})
    source.connect(worklet).connect(ctx.destination)
    return {stop,start(track) {
      let next=0,seq=0,pending=0,errors=0
      worklet.port.onmessage=({data})=>{
        if (closed) return
        const now=speaker.now()
        if (Math.abs(next-now-lead)>150) next=now+lead
        const bytes=new ArrayBuffer(packetSize)
        const header=new DataView(bytes)
        header.setUint32(0,seq,true)
        header.setUint32(4,ctx.sampleRate,true)
        header.setFloat64(8,next,true)
        next+=1000*frames/ctx.sampleRate
        if (pending>=5) return
        new Int16Array(bytes,16).set(data)
        pending++
        request('/packet',{method:'POST',body:bytes,headers:{'X-Track':track,'X-Sequence':seq++}})
          .then(()=>errors=0).catch(()=>{if (!closed && ++errors===8) ended()})
          .finally(()=>pending--)
      }
      if (!audio) return
      video.hidden=false
      const toggle=document.getElementById('moviePlay')
      toggle.textContent='Play movie'
      toggle.onclick=async()=>{
        if (!audio.paused) {audio.pause();toggle.textContent='Play movie';return}
        try {await audio.play();toggle.textContent='Pause movie'}
        catch {ended()}
      }
      audio.onended=()=>toggle.textContent='Replay movie'
      const seek=document.getElementById('movieSeek')
      seek.max=video.duration
      seek.onchange=()=>audio.currentTime=Number(seek.value)
      // Replay the source timeline after the same delay as the network audio.
      const history=[]
      timer=setInterval(()=>{
        history.push({at:performance.now(),time:audio.currentTime,paused:audio.paused})
        const target=performance.now()-lead-1000*frames/ctx.sampleRate
        while (history.length>1 && history[1].at<=target) history.shift()
        const point=history[0]
        if (point.at>target) return
        if (document.activeElement!==seek) seek.value=point.time
        if (Math.abs(video.currentTime-point.time)>.08) video.currentTime=point.time
        if (point.paused) video.pause()
        else if (video.paused) video.play().catch(()=>{})
      },40)
    }}
  } catch (error) {stop();throw error}
}
