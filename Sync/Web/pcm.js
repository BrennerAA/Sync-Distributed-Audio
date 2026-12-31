// Batch render quanta on the audio thread. Only stereo samples leave this processor.
class PCM extends AudioWorkletProcessor {
  constructor() {
    super()
    this.used = 0
    this.samples = new Int16Array(8192)
  }
  process([input]) {
    if (!input.length) return true
    for (let i=0; i<input[0].length; i++) {
      for (let ch=0; ch<2; ch++) {
        const value = (input[ch] || input[0])[i]
        this.samples[this.used++] = Math.round(32767*Math.max(-1,Math.min(1,value)))
      }
      if (this.used === this.samples.length) {
        this.port.postMessage(this.samples)
        this.used = 0
      }
    }
    return true
  }
}
registerProcessor('sync-pcm',PCM)
