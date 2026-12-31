// The server clock is monotonic. Estimate its offset from performance.now()
// with the median of the fastest round trips to reduce jitter from Wi-Fi.
export class Speaker {
  constructor() {
    this.delta = 0
    this.generation = 0
    this.mediaEpoch = 0
    this.sources = new Set()
    this.shift = 0
    this.volume = .75
    this.channel = 'Both'
    this.bass = 0
  }
  async unlock() {
    // Request the same audio category as a music player on supporting phones.
    // Do this inside the Join tap, before creating or resuming Web Audio.
    try {
      if (navigator.audioSession && navigator.audioSession.type !== 'playback')
        navigator.audioSession.type = 'playback'
    } catch { /* Older browsers use their default audio session. */ }
    if (!this.ctx || this.ctx.state === 'closed') {
      this.input = this.split = null
      this.ctx = new AudioContext({latencyHint:'interactive'})
      this.gain = this.ctx.createGain()
      this.gain.gain.value = this.volume
      this.eq = this.ctx.createBiquadFilter()
      this.eq.type = 'lowshelf'
      this.eq.frequency.value = 220
      this.eq.connect(this.gain).connect(this.ctx.destination)
      this.meter = this.ctx.createAnalyser()
      this.samples = new Float32Array(this.meter.fftSize)
      this.gain.connect(this.meter)
      this.eq.gain.value = this.bass
      this.route()
    }
    await this.ctx.resume()
  }
  hasSignal() {
    if (!this.meter) return false
    this.meter.getFloatTimeDomainData(this.samples)
    if (this.samples.some(value=>Math.abs(value)>.0001)) this.lastSignal=performance.now()
    return performance.now()-this.lastSignal<650
  }
  async testTone() {
    await this.unlock()
    const c=this.ctx, tone=c.createOscillator(), envelope=c.createGain()
    const start=c.currentTime+.02
    tone.frequency.value=523
    envelope.gain.setValueAtTime(0,start)
    envelope.gain.linearRampToValueAtTime(.055,start+.02)
    envelope.gain.linearRampToValueAtTime(0,start+.55)
    tone.connect(envelope).connect(this.gain)
    tone.start(start)
    tone.stop(start+.56)
  }
  async restart() {
    this.stop()
    // Keep the decoded song. A fresh context can recover from a stuck output
    // route even when the previous context still reported "running".
    if (this.ctx && this.ctx.state !== 'closed') this.ctx.close().catch(()=>{})
    this.ctx = null
    await this.unlock()
  }
  // An independent media element plays the original bytes directly. Keep it
  // out of the Web Audio graph so a failed graph can't silence both routes.
  setFile(file) {
    if (this.fileURL) URL.revokeObjectURL(this.fileURL)
    this.fileURL=file ? URL.createObjectURL(file) : null
    if (this.player) {
      if (file) this.player.src=this.fileURL
      else this.player.removeAttribute('src')
      this.player.load()
    }
  }
  switchPlayer(useMedia) {
    this.stop()
    if (this.player) {
      this.player.removeAttribute('src')
      this.player.load()
      this.player=null
    }
    this.mediaError=null
    if (useMedia) {
      this.player=new Audio(this.fileURL)
      this.player.volume=this.volume
    }
  }
  scheduleMedia(state) {
    const player=this.player
    const epoch=++this.mediaEpoch
    this.mediaError=null
    clearTimeout(this.mediaTimer)
    const target=state.at+this.shift
    const start=()=>{
      if (this.player!==player || this.mediaEpoch!==epoch) return
      if (!state.playing) { player.pause(); return }
      const position=state.offset+Math.max(0,this.now()-target)/1000
      player.currentTime=position
      player.playbackRate=1
      player.play().catch(error=>{
        if (this.player===player && this.mediaEpoch===epoch)
          this.mediaError=error.name
      })
    }
    const delay=target-this.now()
    if (delay>0) this.mediaTimer=setTimeout(start,delay)
    else start()
  }
  route() {
    const c = this.ctx
    if (!c) return
    this.input ??= c.createGain()
    this.input.disconnect()
    this.split?.disconnect()
    for (const node of this.matrix || []) node.disconnect()
    this.matrix = []
    const count = this.buffer?.numberOfChannels || 2
    if (this.channel === 'Both' || count === 1) {
      this.input.connect(this.eq)
      return
    }
    const roles = ['Left','Right','Center','Sub','Rear L','Rear R']
    const index = roles.indexOf(this.channel)
    this.split = c.createChannelSplitter(count)
    this.input.connect(this.split)
    if (count === 6 || index < 2) {
      this.split.connect(this.eq,index)
      return
    }
    // Stereo matrix. Common content feeds center, differences feed the rears.
    const weights = [[.5,.5],[.5,.5],[.5,-.5],[-.5,.5]][index-2]
    let target = this.eq
    if (index === 3) {
      target = c.createBiquadFilter()
      target.type = 'lowpass'
      target.frequency.value = 120
      target.connect(this.eq)
      this.matrix.push(target)
    }
    weights.forEach((value,i)=>{
      const gain = c.createGain()
      gain.gain.value = value
      this.split.connect(gain,i)
      gain.connect(target)
      this.matrix.push(gain)
    })
  }
  async measure(count=7) {
    const epoch = ++this.generation
    const samples = []
    for (let i=0;i<count;i++) {
      const t = performance.now()
      const answer = await fetch('/time',{signal:AbortSignal.timeout(4000)})
      const {now} = await answer.json()
      const rtt = performance.now()-t
      samples.push({rtt,delta:now-t-rtt/2})
    }
    if (epoch !== this.generation) return
    const best = samples.sort((a,b)=>a.rtt-b.rtt).slice(0,3).sort((a,b)=>a.delta-b.delta)
    this.delta = best[1].delta
  }
  now() { return performance.now()+this.delta }
  position(state) {
    return state.offset + (state.playing ? Math.max(0,this.now()-state.at)/1000 : 0)
  }
  // Estimate the sample the listener is hearing right now.
  audible() {
    const c = this.ctx, stamp = c.getOutputTimestamp?.()
    const age = stamp && performance.now()-stamp.performanceTime
    if (stamp?.contextTime > 0 && age >= 0 && age < 200)
      return stamp.contextTime + age/1000
    return c.currentTime - (c.baseLatency||0) - (c.outputLatency||0)
  }
  stop(time=0) {
    if (time === 0) {
      this.mediaEpoch++
      clearTimeout(this.mediaTimer)
      this.player?.pause()
      for (const source of this.sources) source.stop()
      this.sources.clear()
    } else this.source?.stop(time)
    this.source = null
  }
  schedule(state) {
    if (this.player) return this.scheduleMedia(state)
    const c = this.ctx
    const start = this.audible() + (state.at-this.now()+this.shift)/1000
    const when = Math.max(c.currentTime+.025,start)
    this.stop(when)
    if (!state.playing || !this.buffer) return
    const offset = state.offset + (when-start)
    if (offset >= this.buffer.duration) return
    const source = c.createBufferSource()
    source.buffer = this.buffer
    source.connect(this.input)
    source.onended = () => {
      if (this.source===source) this.source=null
      source.disconnect()
      this.sources.delete(source)
    }
    source.start(when,offset)
    this.sources.add(source)
    this.source = source
    this.when = when
    this.base = offset
    this.rate = 1
  }
  correct(state) {
    if (this.player) {
      const player=this.player
      if (!state.playing || player.paused || player.seeking || this.now()<state.at+this.shift) return
      const pos=this.position(state)-this.shift/1000
      const difference=pos-player.currentTime
      if (Math.abs(difference)>.1) player.currentTime=Math.max(0,pos)
      player.playbackRate=1+Math.max(-.01,Math.min(.01,difference*.5))
      return
    }
    if (!state.playing || this.ctx?.state !== 'running') return
    if (!this.source) {
      if (this.buffer && this.position(state)<this.buffer.duration-.3) this.schedule(state)
      return
    }
    const t = this.audible()
    if (t <= this.when || this.now() < state.at) return
    const actual = this.base + (t-this.when)*this.rate
    const error = this.position(state)-this.shift/1000-actual
    if (Math.abs(error) > .075) return this.schedule(state)
    this.base = actual
    this.when = t
    this.rate = 1+Math.max(-.004,Math.min(.004,error*.4))
    this.source.playbackRate.value = this.rate
  }
}
