"""Integration test against the actual Mac host and two independent browser contexts."""
import sys, subprocess, time
sys.path.insert(0,'.build/test-deps')
from playwright.sync_api import sync_playwright,expect
def verify_signal(page, expected=True):
    end=time.monotonic()+5
    while time.monotonic()<end:
        if page.evaluate('() => window.signal?.()') is expected:
            return
        page.wait_for_timeout(70)
    raise AssertionError(f'Expected audio signal = {expected}')

host=subprocess.Popen([sys.argv[1] if len(sys.argv)>1 else '.build/Sync','--no-open'],stdout=subprocess.PIPE,text=True)
try:
    host.stdout.readline()
    url=host.stdout.readline().strip()
    assert url.startswith('http://127.0.0.1:'),url
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',args=['--mute-audio'])
        main=browser.new_page(viewport={'width':1280,'height':820})
        guest=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
        errors=[]
        for page in [main,guest]:
            # Observe the signal at the final gain node, before the muted test output.
            page.add_init_script("""
              const play = HTMLMediaElement.prototype.play
              HTMLMediaElement.prototype.play = function() {
                window.media = this
                return play.call(this)
              }
              const connect = AudioNode.prototype.connect
              AudioNode.prototype.connect = function(target,...args) {
                if (target === this.context.destination && this instanceof GainNode) {
                  const probe = this.context.createAnalyser()
                  connect.call(this,probe)
                  window.signal = () => {
                    let arr=new Float32Array(probe.fftSize)
                    probe.getFloatTimeDomainData(arr)
                    return arr.some(v=>Math.abs(v)>.001)
                  }
                }
                return connect.call(this,target,...args)
              }
            """)
            page.on('pageerror' ,lambda error: errors.append(str(error)))
            page.set_default_timeout(7000)
        main.goto(url)
        main.wait_for_selector('#create')
        main.screenshot(path='.build/desktop.png')
        main.set_viewport_size({'width':390,'height':844})
        main.screenshot(path='.build/home.png')
        main.click('#create')
        main.wait_for_selector('.ready')
        main.screenshot(path='.build/player.png',full_page=True)
        main.click('#invite')
        main.wait_for_selector('#code')
        main.screenshot(path='.build/invite.png')
        link=main.input_value('#link')
        guest.goto(link)
        guest.click('#join')
        main.click('#close')
        expect(main.locator('.ready')).to_have_count(2)
        assert not guest.is_visible('#play')
        main.click('#library')
        main.get_by_text('5.1 speaker check').first.click()
        expect(guest.locator('#title')).to_have_text('5.1 speaker check')
        expect(main.locator('.ready')).to_have_count(2)
        guest.click('#settings')
        expect(guest.locator('#content')).to_contain_text('Discrete 5.1')
        guest.click('#close')
        print('Six-channel WAV decoded by host and guest.')
        main.route('https://open.spotify.com/**', lambda route: route.fulfill(body='test'))
        main.route('https://embed.music.apple.com/**', lambda route: route.fulfill(body='test'))
        main.click('#library')
        main.click('#services')
        for link, expected in [('open.spotify.com/track/abc','open.spotify.com/embed/track/abc'),
                               ('music.apple.com/us/album/song/123?i=45','embed.music.apple.com/us/album/song/123?i=45')]:
            main.fill('#providerLink','https://'+link)
            main.click('#openProvider')
            expect(main.locator('#provider')).to_have_attribute('src','https://'+expected)
            assert guest.locator('iframe').count()==0
        main.click('#close')
        # Create a short synthetic movie with an audible soundtrack in Chrome.
        main.evaluate("""async () => {
          const canvas=document.createElement('canvas')
          const draw=canvas.getContext('2d')
          const stream=canvas.captureStream(25)
          const ctx=new AudioContext()
          const tone=ctx.createOscillator(), out=ctx.createMediaStreamDestination()
          tone.connect(out)
          tone.start()
          stream.addTrack(out.stream.getAudioTracks()[0])
          const recorder=new MediaRecorder(stream,{mimeType:'video/webm'})
          const chunks=[]
          recorder.ondataavailable=e=>chunks.push(e.data)
          recorder.start()
          const timer=setInterval(()=>draw.fillRect(0,0,Math.random()*300,100),40)
          await new Promise(r=>setTimeout(r,4500))
          clearInterval(timer)
          await new Promise(r=>{recorder.onstop=r;recorder.stop()})
          await ctx.close()
          window.clip=new File(chunks,'sample.webm',{type:'video/webm'})
        }""")
        main.click('#library')
        main.evaluate("""()=>{const dt=new DataTransfer();dt.items.add(window.clip)
          const input=document.querySelector('#movieFile')
          input.files=dt.files;input.dispatchEvent(new Event('change'))}""")
        main.click('#moviePlay')
        expect(guest.locator('#title')).to_have_text('sample.webm')
        verify_signal(guest)
        main.wait_for_timeout(650)
        assert main.locator('#movie').evaluate('v=>v.currentTime > 0.1')
        main.click('#moviePlay')
        main.wait_for_timeout(1300)
        verify_signal(guest,False)
        main.click('#stopLive')
        expect(main.locator('.ready')).to_have_count(2)
        print('Provider URLs, movie video, streamed audio and pause passed.')
        main.evaluate("""()=>{
          navigator.mediaDevices.getDisplayMedia=async()=>{
            const ctx=new AudioContext()
            const out=ctx.createMediaStreamDestination()
            const tone=ctx.createOscillator()
            tone.connect(out)
            tone.start()
            window.testCapture=out.stream
            return out.stream
          }
        }""")
        main.click('#library')
        main.click('#shareTab')
        expect(guest.locator('#title')).to_have_text('Live audio')
        verify_signal(guest)
        main.click('#stopLive')
        expect(main.locator('.ready')).to_have_count(2)
        assert main.evaluate("window.testCapture.getTracks().every(t=>t.readyState==='ended')")
        print('Simulated tab capture and shutdown passed.')
        # Simulate a common microphone hearing the guest 60 ms later in both rounds.
        main.evaluate("""()=>{
          const original=window.fetch
          window.fetch=async(...args)=>{
            const res=await original(...args)
            if (args[1]?.body?.includes?.('"action":"calibrate"')) {
              window.calStart=performance.now()+1250
            }
            return res
          }
          navigator.mediaDevices.getUserMedia=async()=>{
            const ctx=new AudioContext()
            window.fakeMic=ctx.createMediaStreamDestination().stream
            return window.fakeMic
          }
          AnalyserNode.prototype.getFloatFrequencyData=function(arr) {
            const t=performance.now()-window.calStart
            const beep=[20,780,1420,2180].some(at=>t>=at && t<at+80)
            arr.fill(beep?-20:-90)
          }
        }""")
        main.click('#settings')
        main.click('#calibrate')
        expect(main.locator('#calibrate')).to_be_enabled(timeout=9000)
        guest.click('#settings')
        assert -85<=int(guest.input_value('#shift'))<=-35,main.locator('#toast').text_content()
        assert main.evaluate("window.fakeMic.getTracks()[0].readyState==='ended'")
        guest.click('#zero')
        guest.click('#close')
        main.click('#close')
        print('Simulated microphone timing correction and release passed.')

        main.click('#play')
        expect(guest.locator('#elapsed')).to_have_text('0:02')
        guest.screenshot(path='.build/guest.png',full_page=True)
        for page in [main,guest]: verify_signal(page)
        main.reload()
        expect(main.locator('#create')).to_have_text('Resume party')
        main.click('#create')
        expect(main.locator('.ready')).to_have_count(2)
        verify_signal(main)
        verify_signal(guest)
        main.evaluate('window.firstProbe=window.signal')
        main.click('#restartSpeaker')
        assert main.evaluate('window.firstProbe!==window.signal')
        verify_signal(main)
        verify_signal(guest)
        guest.evaluate('window.firstProbe=window.signal')
        guest.click('#restartSpeaker')
        assert guest.evaluate('window.firstProbe!==window.signal')
        verify_signal(guest)
        verify_signal(main)
        guest.click('#mute')
        expect(guest.locator('#status')).to_have_text('This speaker is muted')
        verify_signal(guest,False)
        guest.click('#mute')
        verify_signal(guest)
        main.click('#play')
        for page in [main,guest]: verify_signal(page,False)
        expect(guest.locator('#status')).to_have_text('')
        main.click('#settings')
        main.click('#testSpeaker')
        verify_signal(main)
        expect(main.locator('#signal')).to_contain_text('Audio signal detected')
        verify_signal(guest,False)
        main.click('#close')
        main.locator('#seek').evaluate('el=>{el.value=18;el.dispatchEvent(new Event("change"))}')
        expect(guest.locator('#elapsed')).to_have_text('0:18')
        main.click('#library')
        main.locator('.song',has_text='Timing check').click()
        expect(guest.locator('#title')).to_have_text('Timing check')
        expect(main.locator('.ready')).to_have_count(2)
        main.click('#library')
        main.set_input_files('#file','Sync/Web/nova.m4a')
        expect(guest.locator('#title')).to_have_text('nova')
        expect(main.locator('.ready')).to_have_count(2)
        main.click('#play')
        expect(guest.locator('#elapsed')).to_have_text('0:01')
        guest.reload()
        guest.click('#join')
        verify_signal(guest)
        main.click('#settings')
        main.click('#alternate')
        main.wait_for_timeout(650)
        print('Media playback:',main.evaluate('() => [window.media?.currentTime,window.media?.paused,window.media?.error?.message]'))
        if '--legacy' in sys.argv:
            expect(main.locator('#toast')).to_contain_text('Switched back to Web Audio')
            verify_signal(main)
            verify_signal(guest)
            print('Legacy host automatically recovered after media rejection.')
            browser.close()
            sys.exit(0)
        assert main.evaluate('() => window.media?.currentTime>0 && !window.media.paused && window.media.readyState>=2')
        verify_signal(main,False)
        verify_signal(guest)
        main.click('#play')
        main.wait_for_timeout(700)
        assert main.evaluate('() => window.media.paused')
        main.click('#play')
        main.wait_for_timeout(1200)
        assert main.evaluate('() => !window.media.paused')
        main.click('#settings')
        main.click('#alternate')
        verify_signal(main)
        verify_signal(guest)
        main.click('#pro')
        main.click('#buy')
        main.click('#close')
        for page, channel in [(main,'Left'), (guest,'Right')]:
            page.click('#settings')
            page.locator('#channel button',has_text=channel).click()
            page.click('#close')
            page.click('#settings')
            expect(page.locator('#channel .active')).to_have_text(channel)
            page.click('#close')
            verify_signal(page)
        print('Independent Left and Right selection and signal passed.')
        main.click('#settings')
        main.click('#close')
        guest.click('#settings')
        guest.click('#synchronize')
        guest.click('#close')
        main.click('#leave')
        main.click('#confirm')
        guest.wait_for_selector('#home')
        assert not errors,errors
        print('Host, QR, joining, ready, play/pause, demos, file transfer, Pro preview, tuning and end passed.')
        browser.close()
finally:
    host.terminate()
    host.wait()
