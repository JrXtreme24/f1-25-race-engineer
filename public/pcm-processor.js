// AudioWorkletProcessor: captures mic audio and resamples cleanly to 16kHz Int16 PCM
class Pcm16kProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.buffer = [];
    this.chunkSamples = 1600; // 100ms chunks at 16kHz
    this.resampleOffset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const channel = input[0];
    const ratio = sampleRate / this.targetRate;

    // Linear interpolation downsampling to 16kHz
    let idx = this.resampleOffset;
    let sumSq = 0;
    let count = 0;

    while (idx < channel.length) {
      const i0 = Math.floor(idx);
      const i1 = Math.min(i0 + 1, channel.length - 1);
      const frac = idx - i0;
      const sample = channel[i0] * (1 - frac) + channel[i1] * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      this.buffer.push(int16);
      sumSq += clamped * clamped;
      count += 1;
      idx += ratio;
    }
    this.resampleOffset = idx - channel.length;

    if (this.buffer.length >= this.chunkSamples) {
      const out = new Int16Array(this.buffer.splice(0, this.chunkSamples));
      const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
      this.port.postMessage({ pcm: out.buffer, rms }, [out.buffer]);
    }

    return true;
  }
}

registerProcessor('pcm-16k-processor', Pcm16kProcessor);
