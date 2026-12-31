"""Exercise the real Web Audio routing graph without a server or audio hardware."""
import sys
from pathlib import Path

sys.path.insert(0, '.build/test-deps')
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', args=['--mute-audio'])
    page = browser.new_page()
    errors = page.evaluate("""async source => {
        const url = URL.createObjectURL(new Blob([source], {type:'text/javascript'}))
        const {Speaker} = await import(url)
        const errors = {}
        for (const channel of ['Both', 'Left', 'Right']) {
            const ctx = new OfflineAudioContext(2, 48000, 48000)
            const speaker = new Speaker()
            speaker.ctx = ctx
            speaker.eq = ctx.createGain()
            speaker.eq.connect(ctx.destination)
            speaker.route()
            speaker.channel = channel
            speaker.route()
            const src = ctx.createBufferSource()
            src.buffer = ctx.createBuffer(2, ctx.length, ctx.sampleRate)
            const inputs = [0,1].map(i => src.buffer.getChannelData(i))
            inputs.forEach((data,i) => {
                for (let j=0; j<data.length; j++) data[j] = .5*Math.sin((i+1)*.05*j)
            })
            src.connect(speaker.input)
            src.start()
            const result = await ctx.startRendering()
            let max = 0
            for (const i of [0,1]) {
                const expected = inputs[channel === 'Both' ? i : Number(channel === 'Right')]
                result.getChannelData(i).forEach((v,j) => {
                    max = Math.max(max, Math.abs(v-expected[j]))
                })
            }
            errors[channel] = max
        }
        const roles=['Left','Right','Center','Sub','Rear L','Rear R']
        for (const [index,role] of roles.entries()) {
            const ctx=new OfflineAudioContext(2,48000,48000)
            const src=ctx.createBufferSource()
            src.buffer=ctx.createBuffer(6,48000,48000)
            roles.forEach((_,i)=>src.buffer.getChannelData(i).fill((i+1)/8))
            const speaker=new Speaker()
            speaker.ctx=ctx
            speaker.eq=ctx.createGain()
            speaker.eq.connect(ctx.destination)
            speaker.buffer=src.buffer
            speaker.channel=role
            speaker.route()
            src.connect(speaker.input)
            src.start()
            const result=await ctx.startRendering()
            let max=0
            for (let i=0;i<2;i++) result.getChannelData(i).forEach(v=>{
                max=Math.max(max,Math.abs(v-(index+1)/8))
            })
            errors['5.1 '+role]=max
        }
        return errors
    }""", Path('Sync/Web/sound.js').read_text())
    browser.close()
    print('Peak absolute sample error by mode', errors)
    assert all(error <= 1e-6 for error in errors.values())
