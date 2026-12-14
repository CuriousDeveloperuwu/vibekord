class MicrophoneGainProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'enabled', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' }
    ];
  }

  constructor() {
    super();
    this.power = 0;
    this.gain = 1;
    this.clipFrames = 0;
    this.speechFrames = 0;
    this.quietFrames = 0;
    this.clipping = false;
  }

  process(inputs, outputs, { enabled }) {
    const signal = inputs[0]?.[0];
    const raw = inputs[1]?.[0];
    const output = outputs[0]?.[0];
    if (!output) return true;

    const adaptive = enabled[0];
    let power = 0;
    let peak = 0;
    let inputClipped = false;
    for (let i = 0; i < output.length; i++) {
      const sample = signal?.[i] ?? 0;
      power += sample * sample;
      if (adaptive) peak = Math.max(peak, Math.abs(sample));
      if (Math.abs(raw?.[i] ?? 0) >= 0.999) inputClipped = true;
    }
    const duration = output.length / sampleRate;
    this.clipFrames = inputClipped ? Math.round(sampleRate * 0.75) : Math.max(0, this.clipFrames - output.length);
    const clipping = this.clipFrames > 0;
    if (clipping !== this.clipping) {
      this.clipping = clipping;
      this.port.postMessage({ clipping });
    }

    power /= output.length;
    this.power += (1 - Math.exp(-duration / 0.15)) * (power - this.power);
    const speech = power > 0.000063;
    this.speechFrames = speech ? Math.min(sampleRate, this.speechFrames + output.length) : 0;
    this.quietFrames = speech ? 0 : Math.min(sampleRate, this.quietFrames + output.length);
    if (!adaptive) {
      // keep the level estimate warm for live enable without processing the output
      if (signal && signal.length === output.length) output.set(signal);
      else {
        for (let i = 0; i < output.length; i++) output[i] = signal?.[i] ?? 0;
      }
      this.gain = 1;
      return true;
    }

    const peakLimit = 0.8 / Math.max(peak, 0.001);
    let target = Math.min(1, peakLimit);
    if (speech && this.speechFrames >= sampleRate * 0.12) {
      target = Math.max(0.25, Math.min(2, 0.126 / Math.sqrt(this.power), peakLimit));
    } else if (this.quietFrames < sampleRate * 0.35) {
      target = Math.min(this.gain, peakLimit);
    }
    const seconds = speech && target < this.gain ? 0.025 : 0.9;
    const nextGain = this.gain + (1 - Math.exp(-duration / seconds)) * (target - this.gain);
    for (let i = 0; i < output.length; i++) {
      const gain = this.gain + (nextGain - this.gain) * ((i + 1) / output.length);
      output[i] = (signal?.[i] ?? 0) * gain;
    }
    this.gain = nextGain;
    return true;
  }
}

registerProcessor('vibekord-microphone-gain', MicrophoneGainProcessor);
