import {capture,listen} from './live.js'
let broadcast
import {Speaker} from './sound.js'
import {icon,paintRing,cover} from './art.js'

const $ = id=>document.getElementById(id)
const invite = new URLSearchParams(location.hash.slice(1))
window.addEventListener('hashchange',()=>location.reload())
const hostKey = invite.get('host')
const joining = invite.get('join')
const native = window.webkit?.messageHandlers?.store
const speaker = new Speaker()
const demos = {tide:'High Tide',nova:'Afterglow',click:'Timing check',surround:'5.1 speaker check'}
const themes = {Lime:['192,250,98',82],Ice:['130,215,255',198],Rose:['255,156,190',340]}
let session, state, loaded, loading, failed, busy=false, offline=false, seeking=false
let pro=false, price, preview=false, theme='Lime', toastTimer, lastVolume=75, qrURL, wake
const active = s => s && s===session
const wait = ms=>new Promise(r=>setTimeout(r,ms))
const time = t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
function range(input) {
  input.style.setProperty('--progress',100*(input.value-input.min)/(input.max-input.min)+'%')
}
function toast(message) {
  clearTimeout(toastTimer)
  const el=$('toast')
  ;($('modal').open ? $('modal') : document.body).append(el)
  el.textContent=message
  el.hidden=false
  toastTimer=setTimeout(()=>el.hidden=true,4400)
}
function modal(title,html) {
  $('toast').hidden=true
  $('heading').textContent=title
  $('content').innerHTML=html
  if (!$('modal').open) $('modal').showModal()
  $('modal').scrollTop=0
}
function close() { $('modal').close() }
$('close').onclick=close
$('modal').onclose=()=>{
  $('provider')?.remove()
  if (qrURL) URL.revokeObjectURL(qrURL)
  $('toast').hidden=true
}
document.querySelectorAll('[data-icon]').forEach(i=>i.innerHTML=icon(i.dataset.icon))
paintRing()
$('create').hidden=!hostKey
$('pro').hidden=!hostKey
function resumeLabel(resuming) {
  $('create').innerHTML='<i>'+icon(resuming?'play':'plus')+'</i>'+(resuming?'Resume party':'Start a party')
}
// The Mac server outlives a browser tab. Keep the existing invite, song
// and guests when the host refreshes to recover local audio.
if (hostKey) {
  $('create').disabled=true
  api('state',{},hostKey).then(()=>resumeLabel(true)).catch(()=>{})
    .finally(()=>{ $('create').disabled=false })
}
if (!hostKey) {
  $('join').className='primary'
  if (joining) {
    $('join').innerHTML='<i>'+icon('volume')+'</i>Join this party'
    $('tagline').textContent='Use this phone as a speaker. Start at a low volume.'
  }
}
$('help').onclick=()=>modal('How to sync',`
  <p><strong>1. Connect</strong><br>Put everyone on the same trusted Wi-Fi or personal hotspot. Some networks block connections between phones.</p>
  <p><strong>2. Invite</strong><br>The host starts a party and taps Invite. Friends scan the QR with their phone camera and tap Join this party.</p>
  <p><strong>3. Play</strong><br>Wait for speakers to show Ready. Use the music icon to choose a track. Keep screens on, with speakers at a comfortable volume.</p>
  <p>Hearing an echo? Play Timing check and open Tune on the phone that sounds early or late.</p>`)

async function request(path,options={},key=session?.key) {
  const res=await fetch(path,{...options,signal:AbortSignal.timeout(path==='/audio'||path==='/upload'?30000:9000),
    headers:{'X-Sync':key||'',...options.headers}})
  if (!res.ok) {
    const data=await res.json().catch(()=>({}))
    throw Object.assign(new Error(data.error||'Could not connect to the host.'),{status:res.status})
  }
  return res
}
async function api(action,data={},key) {
  const res=await request('/api',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action,...data})},key)
  return res.json()
}
function device() {
  const ua=navigator.userAgent
  return /iPhone/.test(ua)?'iPhone':/Android/.test(ua)?'Android':navigator.maxTouchPoints>1?'Tablet':/Mac/.test(ua)?'Mac':'Computer'
}
async function keepAwake() {
  try {
    if (session && !document.hidden && (!wake||wake.released)) wake=await navigator.wakeLock?.request('screen')
  } catch {}
}
async function enter(host) {
  if (session) return
  const s=session={host,key:hostKey}
  $('create').disabled=$('join').disabled=true
  try {
    await speaker.unlock()
    await speaker.measure()
    let initial
    if (host) {
      try { initial=await api('state') }
      catch(e) {
        if (e.status!==410) throw e
        initial=await api('create',{name:device()})
      }
    } else {
      const {key}=await api('join',{code:joining,name:device()})
      s.key=key
      initial=await api('state')
    }
    $('home').hidden=$('help').hidden=true
    $('room').hidden=$('leave').hidden=false
    $('library').hidden=$('transport').hidden=$('invite').hidden=!host
    $('seek').disabled=!host
    $('guestNote').hidden=host
    $('leave').textContent=host?'End':'Leave'
    accept(initial)
    keepAwake()
    poll(s)
  } catch(e) { reset(); toast(e.message) }
  finally { $('create').disabled=$('join').disabled=false }
}
$('create').onclick=()=>enter(true)
$('join').onclick=()=>{
  if (joining) return enter(false)
  modal('Join a party',`
    <p>Connect to the host’s Wi-Fi or hotspot, then scan their invite with your phone camera. You can also paste their link below.</p>
    <input id="address" type="url" aria-label="Invite link" placeholder="Paste an invite link">
    <button id="connect" class="primary">Open invite</button>`)
  $('connect').onclick=()=>{
    try {
      const url=new URL($('address').value.trim())
      if (url.protocol!=='http:'||!/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)||!url.port||url.pathname!=='/'||
         url.username||url.password||url.search||!/^#join=[a-f0-9]{32}$/.test(url.hash)) throw Error()
      if (native) native.postMessage({action:'join',url:url.href})
      else location.assign(url.href)
    } catch {toast('Paste the complete link from the host’s Invite screen.')}
  }
}
function stopCapture() {
  broadcast?.stop()
  broadcast=null
  $('movieControls').hidden=true
  $('art').hidden=false
}
function reset() {
  stopCapture()
  if (hostKey) resumeLabel(false)
  session=state=loaded=loading=failed=null
  busy=offline=seeking=false
  speaker.switchPlayer(false)
  speaker.setFile(null)
  speaker.buffer=null
  speaker.ctx?.suspend().catch(()=>{})
  wake?.release()
  wake=null
  $('home').hidden=$('help').hidden=false
  $('room').hidden=$('leave').hidden=true
  close()
}
$('leave').onclick=()=>{
  modal($('leave').textContent+' party?',`<p>${session.host?'Music will stop for everyone and the invite will expire.':'Music will stop on this speaker.'}</p>
    <button id="confirm" class="secondary danger">${$('leave').textContent} party</button>`)
  $('confirm').onclick=()=>{api('leave').catch(()=>{});reset()}
}
async function poll(s) {
  while (active(s)) {
    try {
      const update=await api('state',{version:state.version},s.key)
      if (!active(s)) break
      offline=false
      accept(update)
    } catch(e) {
      if (!active(s)) break
      if (e.status===410) {reset();toast(e.message);break}
      offline=true
      await wait(1200)
    }
  }
}
function accept(update) {
  if (!session || state && update.version<=state.version) return
  const previous=state
  state=update
  const cal=state.calibration
  if (cal && cal.at!==previous?.calibration?.at && speaker.ctx?.state==='running') {
    for (let round=0;round<2;round++) {
      const time=cal.at+(round*cal.count+cal.slot)*700
      const ctx=speaker.ctx, start=speaker.audible()+(time-speaker.now())/1000
      if (start<ctx.currentTime) continue
      const tone=ctx.createOscillator(), gain=ctx.createGain()
      tone.frequency.value=1500
      gain.gain.setValueAtTime(0,start)
      gain.gain.linearRampToValueAtTime(.12,start+.005)
      gain.gain.linearRampToValueAtTime(0,start+.105)
      tone.connect(gain).connect(speaker.gain)
      speaker.sources.add(tone)
      tone.onended=()=>speaker.sources.delete(tone)
      tone.start(start)
      tone.stop(start+.11)
    }
  }
  if (cal && state.correction!==undefined &&
      (cal.at!==previous?.calibration?.at || previous.correction===undefined)) {
    speaker.shift=state.correction
    if ($('shift')) {
      $('shift').value=speaker.shift
      $('shift').oninput()
    }
    toast('Timing adjusted to '+speaker.shift+' ms')
  }
  const changed=previous?.track!==state.track
  if (changed) {
    stopCapture()
    const live=state.demo==='live'
    $('stopLive').hidden=!live||!session.host
    $('seek').hidden=$('elapsed').parentElement.hidden=live
    $('transport').hidden=live||!session.host
    $('title').textContent=state.title
    $('artist').textContent=live?'Live audio':state.demo==='surround'?'L · R · Center · Sub · Rear L · Rear R':state.demo==='click'?'Calibration · 120 BPM':state.demo?'Sync Originals':'Local audio'
    cover($('cover'),live?'':state.demo)
    loadTrack(session,state.track)
  } else if (loaded===state.track && (state.at!==previous.at||state.playing!==previous.playing)) {
    speaker.schedule(state)
  }
  $('count').textContent=state.members.length
  $('people').replaceChildren(...state.members.map((person,i)=>{
    const row=document.createElement('div')
    row.className='row person'
    row.innerHTML='<i>'+icon('phone')+'</i><strong></strong><small></small>'
    row.children[1].textContent=person.name+(i===0?' · Host':'')
    const label=row.children[2]
    label.textContent=person.ready?'Ready':'Loading'
    label.className=person.ready?'ready':''
    return row
  }))
  $('play').innerHTML='<i>'+icon(state.playing?'pause':'play')+'</i>'
  $('play').ariaLabel=state.playing?'Pause':'Play'
  refresh()
}
async function loadTrack(s,track) {
  speaker.stop()
  speaker.setFile(null)
  speaker.buffer=null
  loaded=failed=null
  loading=track
  try {
    if (state.demo==='live') {
      speaker.switchPlayer(false)
      speaker.route()
      if (!s.host) accept(await api('ready',{track},s.key))
      if (!active(s)||state.track!==track) return
      loaded=track
      loading=null
      listen(speaker,track,request,()=>active(s)&&loaded===track)
      return
    }
    const file=await (await request('/audio',{headers:{'X-Track':track}},s.key)).blob()
    const buffer=await speaker.ctx.decodeAudioData(await file.arrayBuffer())
    if (!active(s)||loading!==track) return
    if (state.demo==='surround' && buffer.numberOfChannels!==6) throw Error('Downmix')
    const update=await api('ready',{track,duration:buffer.duration},s.key)
    if (!active(s)||loading!==track) return
    accept(update)
    if (state.track!==track) return
    if (s.host && !native) speaker.setFile(file)
    speaker.buffer=buffer
    speaker.route()
    loaded=track
    loading=null
    if (state.playing) speaker.schedule(state)
  } catch(e) {
    if (!active(s)||loading!==track) return
    loading=null
    failed=track
    toast(state.demo==='surround'?'This browser could not decode six channels. Try Chrome.':'Couldn’t load the track. Retry or choose a compatible file.')
  }
}
function refresh() {
  if (!state) return
  if (speaker.mediaError==='NotSupportedError') {
    speaker.switchPlayer(false)
    if (loaded && state.playing) speaker.schedule(state)
    toast('Switched back to Web Audio. Relaunch Start Sync.command for the updated player, or try a different file.')
  }
  const waiting=state.at>speaker.now()
  const pending=state.members.some(person=>!person.ready)
  const blocked=speaker.player?!!speaker.mediaError:speaker.ctx?.state!=='running'
  $('resume').hidden=!blocked&&!failed
  $('resume').textContent=failed?'Retry audio':'Enable speaker'
  $('restartSpeaker').hidden=!loaded||!state.playing||!speaker.volume
  if ($('signal')) $('signal').textContent=blocked?'Audio paused':!speaker.volume?'Muted':
    speaker.player?(speaker.player.paused?'Media player paused':'Media player running'):
    speaker.hasSignal()?'Audio signal detected. If silent, check the speaker icon on this browser tab.':'No audio signal right now'
  $('status').textContent=offline?'Reconnecting to host…':failed?'Track failed to load':
    blocked?'Audio paused on this device':
    loading?'Loading audio…':!speaker.volume?'This speaker is muted':waiting?'Syncing…':
    pending?'Some speakers are still loading':state.playing?'Playing together':''
  $('back').disabled=$('play').disabled=$('seek').disabled=!session.host||!!loading||!!failed||busy||waiting||offline
  const p=Math.min(state.duration,speaker.position(state))
  $('seek').max=state.duration||1
  if (!seeking) $('seek').value=p
  $('elapsed').textContent=time(seeking?Number($('seek').value):p)
  $('duration').textContent=time(state.duration)
  range($('seek'))
}
setInterval(refresh,140)
setInterval(()=>{if (state&&loaded) speaker.correct(state)},1500)
setInterval(()=>{if (state&&!document.hidden) speaker.measure(5).catch(()=>{})},12000)
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden && state) {keepAwake();resync().catch(()=>{})}
})
async function resync() {
  await speaker.unlock()
  await speaker.measure()
  if (loaded && state?.playing) speaker.schedule(state)
}
$('resume').onclick=async()=>{
  if (speaker.player && loaded && state.playing) return speaker.schedule(state)
  try {await resync();if (failed) loadTrack(session,state.track)} catch(e) {toast(e.message)}
}
$('restartSpeaker').onclick=async()=>{
  const s=session
  $('restartSpeaker').disabled=true
  try {
    if (speaker.player) speaker.switchPlayer(true)
    else await speaker.restart()
    if (active(s) && loaded && state.playing) speaker.schedule(state)
    if (active(s)) toast('Speaker restarted. Still silent? Open Tune to test this device.')
  } catch {toast('Couldn’t restart audio. Reload this tab and rejoin the party.')}
  finally { $('restartSpeaker').disabled=false }
}
async function control(action,params) {
  const s=session
  if (busy||!s?.host) return
  busy=true
  try {
    await speaker.unlock()
    const update=await api(action,params,s.key)
    if (active(s)) accept(update)
  } catch(e) {toast(e.message)}
  finally {busy=false;refresh()}
}
function transport(playing,position) { control('transport',{playing,position,track:state.track}) }
$('play').onclick=()=>transport(!state.playing)
$('back').onclick=()=>transport(state.playing,0)
$('seek').oninput=()=>{seeking=true;refresh()}
$('seek').onchange=()=>{seeking=false;transport(state.playing,Number($('seek').value))}
$('next').onclick=()=>control('demo',{demo:state.demo==='tide'?'nova':'tide'})
$('library').onclick=()=>{
  modal('Choose audio',`
    <div id="tracks"></div>
    ${!native?`<button class="secondary" id="chooseMovie">Play a local movie</button>
    <input hidden id="movieFile" type="file" accept="video/*">
    ${navigator.mediaDevices?.getDisplayMedia?'<button class="secondary" id="shareTab">Share live audio</button>':''}
    <p>Share only audio you have permission to send. Choose a separate tab with audio enabled. Only sound goes to guests.</p>
    <button class="secondary" id="services">Spotify or Apple Music · host only</button>`:''}
    <input hidden type="file" id="file" accept="audio/*,.m4a,.mp3,.wav">
    <button id="upload" class="secondary"><i>${icon('upload')}</i>Choose a local file</button>
    <p>Up to 25 MB and 10 minutes. Use audio you have permission to share. Each speaker receives a copy over the local network.</p>`)
  for (const [demo,title] of Object.entries(demos)) {
    const b=document.createElement('button')
    b.className='song'
    b.innerHTML='<canvas width="128" height="128"></canvas><span>'+title+'<small>'+
      (demo==='surround'?'One tone per channel':demo==='click'?'Calibration pulse':'Sync Originals')+'</small></span>'+(state.demo===demo?'<i>'+icon('check')+'</i>':'')
    cover(b.firstChild,demo)
    b.onclick=()=>{close();control('demo',{demo})}
    $('tracks').append(b)
  }
  if (!native) {
    $('services').onclick=services
    $('chooseMovie').onclick=()=>$('movieFile').click()
    $('movieFile').onchange=e=>{if(e.target.files[0]) startLive(e.target.files[0])}
    if ($('shareTab')) $('shareTab').onclick=()=>startLive()
  }
  $('upload').onclick=()=>$('file').click()
  $('file').onchange=async e=>{
    const file=e.target.files[0],s=session,button=$('upload')
    if (!file) return
    if (file.size>25*1024*1024) return toast('Choose a file smaller than 25 MB.')
    button.disabled=true
    button.textContent='Checking audio…'
    try {
      const buffer=await speaker.ctx.decodeAudioData(await file.arrayBuffer())
      if (buffer.duration>600) throw Error('Choose a track under 10 minutes.')
      if (!active(s)||!$('modal').open||button!==$('upload')) return
      button.textContent='Sharing…'
      const res=await request('/upload',{method:'POST',body:file,headers:{
        'X-Name':encodeURIComponent(file.name.replace(/\.[^.]*$/,'')),'X-Duration':String(buffer.duration)
      }},s.key)
      if (active(s)) {accept(await res.json());close()}
    } catch(e) {
      toast(e.name==='EncodingError'?'Try an unprotected MP3, WAV or M4A.':e.message)
      button.disabled=false
      button.textContent='Choose a local file'
    }
  }
}
$('invite').onclick=async()=>{
  modal('Invite friends',`<p>Join the same Wi-Fi or hotspot, then scan this code with a phone camera.</p>
    <select id="interfaces" aria-label="Network address" hidden></select>
    <img id="code" alt="Party QR code" hidden>
    <input readonly id="link" aria-label="Party link">
    <button id="copy" class="primary">Copy link</button>
    <p id="network">Share only with people you trust. Anyone with this link on your network can join and receive the audio.</p>`)
  const select=$('interfaces')
  try {
    const {links}=await api('state')
    if (!select.isConnected) return
    for (const link of links) select.add(new Option(new URL(link).hostname,link))
    select.hidden=links.length<2
    select.onchange=async()=>{
      const url=select.value
      $('link').value=url
      if (new URL(url).hostname==='127.0.0.1') $('network').textContent='No Wi-Fi address found. Connect to Wi-Fi or a hotspot and reopen Invite.'
      try {
        const png=await (await request('/qr',{headers:{'X-Link':url}})).blob()
        if (!select.isConnected||select.value!==url) return
        if(qrURL) URL.revokeObjectURL(qrURL)
        $('code').src=qrURL=URL.createObjectURL(png)
        $('code').hidden=false
      } catch { toast('QR unavailable. Copy the link instead.') }
    }
    select.onchange()
    $('copy').onclick=async()=>{
      const link=$('link')
      try { await navigator.clipboard.writeText(link.value) } catch {
        link.select()
        if (!document.execCommand('copy')) return toast('Select the link and copy it.')
      }
      toast('Invite copied')
    }
  } catch(e) {toast(e.message)}
}
function volume(value) {
  $('volume').value=value
  range($('volume'))
  $('level').textContent=value+'%'
  $('mute').innerHTML='<i>'+icon(value?'volume':'muted')+'</i>'
  $('mute').ariaLabel=value?'Mute':'Unmute'
  speaker.volume=value/100
  if (speaker.player) speaker.player.volume=speaker.volume
  if (speaker.gain) speaker.gain.gain.setTargetAtTime(speaker.volume,speaker.ctx.currentTime,.01)
  if (value) lastVolume=value
}
volume(75)
$('volume').oninput=e=>volume(Number(e.target.value))
$('mute').onclick=()=>volume(speaker.volume?0:lastVolume)
function segments(id,values,current,choose) {
  const box=$(id)
  for(const name of values){
    const b=document.createElement('button')
    b.textContent=name
    b.classList.toggle('active',name===current)
    b.onclick=()=>{
      for(const item of box.children) item.classList.toggle('active',item===b)
      choose(name)
    }
    box.append(b)
  }
}
function applyTheme(name) {
  theme=name
  const [rgb,hue]=themes[name]
  document.documentElement.style.setProperty('--lime','rgb('+rgb+')')
  document.documentElement.style.setProperty('--tint',rgb)
  paintRing(hue)
}
function tune() {
  modal('Tune this speaker',`
    ${speaker.fileURL?`<button id="alternate" class="primary">${speaker.player?'Use Web Audio':'Try alternate player'}</button>
    <p>Changes only this Mac. The alternate player bypasses channel and bass effects.</p>`:''}
    <button id="testSpeaker" class="secondary">Play a quiet test tone</button>
    <p id="signal"></p>
    <label>Speaker position</label><p>${speaker.buffer?.numberOfChannels===6?'Discrete 5.1 · Sub plays the LFE channel':speaker.buffer?.numberOfChannels===1?'Mono · all positions play the same sound':'Stereo · Center blends both sides, Sub filters bass and rears play differences. Matching sides give silent rears.'}</p>
    <label>Channel</label><div class="segments" id="channel"></div>
    <label for="shift" class="space">Timing <em id="shiftValue"></em></label>
    <input id="shift" type="range" min="-250" max="250" step="5" value="${speaker.shift}">
    <div class="space rangeLabels"><span>Earlier</span><span>Later</span></div>
    <p>Hearing this speaker lag? Move it earlier. Use the Timing check track to line up the clicks.</p>
    ${session.host&&!native&&navigator.mediaDevices?.getUserMedia?`
    <button id="calibrate" class="secondary">Auto-calibrate speakers</button>
    <p>Pause playback and unmute all speakers. The Mac microphone listens for two rounds of quiet beeps. Audio stays on this device. Successful calibration replaces manual timing.</p>`:''}
    <button id="synchronize" class="secondary">Re-sync now</button>
    <button id="zero" class="bare text">Reset timing</button>
    ${pro?'<div id="effects"></div>':hostKey?'<button class="secondary" id="extras">Explore Sync Pro</button>':''}`)
  if ($('alternate')) $('alternate').onclick=async()=>{
    const media=!speaker.player
    speaker.switchPlayer(media)
    close()
    if (!media) await speaker.unlock()
    if (loaded && state?.playing) speaker.schedule(state)
    toast(media?'Using alternate player on this Mac':'Using Web Audio on this Mac')
  }
  $('testSpeaker').hidden=!!speaker.player
  $('testSpeaker').onclick=async()=>{
    if (!speaker.volume) return toast('Unmute this speaker first.')
    try { await speaker.testTone() }
    catch {toast('Couldn’t start audio. Try Restart speaker.')}
  }
  const shift=$('shift')
  shift.oninput=()=>{
    range(shift)
    $('shiftValue').textContent=shift.value+' ms'
  }
  shift.oninput()
  shift.onchange=()=>{
    speaker.shift=Number(shift.value)
    if (loaded && state.playing) speaker.schedule(state)
  }
  $('zero').onclick=()=>{shift.value=0;shift.oninput();shift.onchange()}
  if ($('calibrate')) $('calibrate').onclick=calibrate
  $('synchronize').onclick=()=>resync().then(()=>toast('Clock refreshed')).catch(()=>toast('Couldn’t reach the host.'))
  segments('channel',['Both','Left','Right','Center','Sub','Rear L','Rear R'],speaker.channel,name=>{speaker.channel=name;speaker.route()})
  if(pro) effects()
  else if(hostKey) $('extras').onclick=showPro
}
$('settings').onclick=tune
function effects() {
  $('effects').innerHTML=`
    <label for="bass">Bass <em id="db"></em></label><input id="bass" type="range" min="-6" max="6" value="${speaker.bass}">
    <label>Colour</label><div class="segments" id="theme"></div>`
  segments('theme',Object.keys(themes),theme,applyTheme)
  $('bass').oninput=e=>{
    const value=Number($('bass').value)
    speaker.bass=value
    if(speaker.eq) speaker.eq.gain.value=value
    $('db').textContent=value+' dB'
    range($('bass'))
  }
  $('bass').oninput()
}
function showPro() {
  modal('Sync Pro',`
    <p>Adjust bass and change your colour theme on this device.</p>
    ${pro?'<div id="effects"></div>':`<p>Hosting, joining, playback and timing controls stay free.</p>
    <button id="buy" class="primary">${native?'Unlock Pro':'Preview Pro'}</button>`}
    ${native?'<button id="restore" class="bare text">Restore purchases</button>':'<p>Mac preview only. No payment is taken.</p>'}
    ${preview?'<button id="exitPreview" class="secondary">End preview</button>':''}`)
  if (pro) effects()
  else if (native) {
    $('buy').textContent=price?'Unlock Pro · '+price:'Check availability'
    $('buy').onclick=()=>native.postMessage({action:price?'purchase':'price'})
  } else $('buy').onclick=()=>{preview=pro=true;showPro()}
  if(native) $('restore').onclick=()=>native.postMessage({action:'restore'})
  if (preview) $('exitPreview').onclick=()=>{
    preview=pro=false
    resetEffects()
    close()
  }
}
function resetEffects() {
  speaker.bass=0
  if (speaker.eq) speaker.eq.gain.value=0
  applyTheme('Lime')
}
$('pro').onclick=showPro
window.storeUpdate=data=>{
  price=data.price
  if (pro&&!data.owned) resetEffects()
  pro=data.owned
  if ($('modal').open&&$('heading').textContent==='Sync Pro') showPro()
  if(data.message) toast(data.message)
}
native?.postMessage({action:'refresh'})

$('stopLive').onclick=()=>{
  stopCapture()
  control('demo',{demo:'tide'})
}
window.addEventListener('pagehide',stopCapture)
async function startLive(file) {
  const s=session
  if (broadcast || state.demo==='live') return toast('Stop sharing before starting another live source.')
  close()
  let source
  try {
    source=await capture(file,speaker,request,()=>{
      if (broadcast===source) $('stopLive').click()
    })
    if (!active(s)) return source.stop()
    const update=await api('live',{name:file?.name||'Live audio'},s.key)
    if (!active(s)) return source.stop()
    accept(update)
    if (state.track!==update.track) return source.stop()
    broadcast=source
    source.start(update.track)
    $('movieControls').hidden=!file
    $('art').hidden=!!file
  } catch(e) {
    source?.stop()
    toast(e.message)
  }
}
function services() {
  if (state.demo==='live'||state.playing) return toast('Pause the party or stop sharing first.')
  modal('Listen on this Mac',`
    <p>Paste a Spotify or Apple Music share link. The official player runs here only and may offer a preview. Closing this window stops it. No service audio goes to speakers.</p>
    <input id="providerLink" type="url" aria-label="Music link" placeholder="Paste a song, album or playlist link">
    <button id="openProvider" class="primary">Load player</button>
    <p>Loading connects this browser to the selected music service.</p>`)
  $('openProvider').onclick=()=>{
    try {
      const url=new URL($('providerLink').value)
      const path=url.pathname.replace(/^\/intl-[a-z]+\//,'/')
      let src
      if (url.hostname==='open.spotify.com' && /^\/(album|track|playlist)\/[a-zA-Z0-9]+$/.test(path))
        src='https://open.spotify.com/embed'+path
      if (url.hostname==='music.apple.com' && /^\/[a-z]{2}\/(album|song|playlist)\//.test(path))
        src='https://embed.music.apple.com'+path+(url.searchParams.has('i')?'?i='+encodeURIComponent(url.searchParams.get('i')):'')
      if (!src || url.protocol!=='https:') throw Error()
      $('provider')?.remove()
      const frame=document.createElement('iframe')
      frame.src=src
      frame.id='provider'
      frame.title='Official music player'
      frame.height=352
      frame.allow='autoplay; encrypted-media; fullscreen'
      $('content').append(frame)
    } catch {toast('Use a full https link from open.spotify.com or music.apple.com.')}
  }
}

// Compare pulse arrivals at a single microphone, cancelling the common input latency.
async function calibrate() {
  const button=$('calibrate'), s=session
  if (state.playing || state.demo==='live') return toast('Pause music or stop sharing first.')
  button.disabled=true
  button.textContent='Listening…'
  let mic
  try {
    mic=await navigator.mediaDevices.getUserMedia({audio:{
      echoCancellation:false,noiseSuppression:false,autoGainControl:false
    }})
    const current=()=>active(s)&&$('modal').open&&button===$('calibrate')
    if (!current()) return
    const ctx=speaker.ctx, analyzer=ctx.createAnalyser()
    analyzer.fftSize=1024
    analyzer.smoothingTimeConstant=0
    ctx.createMediaStreamSource(mic).connect(analyzer)
    const bins=new Float32Array(analyzer.frequencyBinCount)
    const bin=Math.round(1500*analyzer.fftSize/ctx.sampleRate)
    const level=()=>{
      analyzer.getFloatFrequencyData(bins)
      return Math.max(...bins.slice(bin-1,bin+2))
    }
    let floor=-72
    for (let i=0;i<30;i++) {
      floor=Math.max(floor,level())
      await wait(10)
    }
    if (!current()) return
    const update=await api('calibrate',{},s.key)
    if (!current()) return
    accept(update)
    const {at,count}=update.calibration
    const arrivals=[]
    for (let i=0;i<count*2;i++) {
      const scheduled=at+i*700
      while (speaker.now()<scheduled+430) {
        if (!current() || state.calibration?.at!==at) return
        const delta=speaker.now()-scheduled
        if (delta>=-100 && level()>floor+12) {
          arrivals.push(delta)
          break
        }
        await wait(6)
      }
      if (arrivals.length!==i+1) throw Error('Missed a beep. Check volumes and retry in a quiet room.')
    }
    const values=arrivals.slice(0,count).map((first,i)=>{
      const second=arrivals[i+count]
      if (Math.abs(first-second)>35) throw Error('Inconsistent beeps. Try again in a quiet room.')
      const correction=(arrivals[0]+arrivals[count]-first-second)/2
      if (Math.abs(correction)>250) throw Error('Delay exceeds the timing range.')
      return 5*Math.round(correction/5)
    })
    const result=await api('adjust',{at,values},s.key)
    if (active(s)) accept(result)
  } catch(e) {toast(e.message)}
  finally {
    mic?.getTracks().forEach(t=>t.stop())
    button.disabled=false
    button.textContent='Auto-calibrate speakers'
  }
}
