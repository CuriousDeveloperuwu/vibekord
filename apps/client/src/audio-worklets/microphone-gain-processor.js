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

    let power = 0;
    let peak = 0;
    let inputClipped = false;
    for (let i = 0; i < output.length; i++) {
      const sample = signal?.[i] ?? 0;
      power += sample * sample;
      peak = Math.max(peak, Math.abs(sample));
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
    let target = 1;
    if (enabled[0]) {
      // attenuate peaks promptly, but require sustained audio before boosting
      target = Math.min(1, 0.8 / Math.max(peak, 0.001));
      if (speech && this.speechFrames >= sampleRate * 0.12) {
        target = Math.max(0.25, Math.min(2, 0.126 / Math.sqrt(this.power), 0.8 / Math.max(peak, 0.001)));
      } else if (this.quietFrames < sampleRate * 0.35) {
        target = Math.min(this.gain, 0.8 / Math.max(peak, 0.001));
      }
    }
    const seconds = speech && target < this.gain ? 0.025 : 0.9;
    const nextGain = this.gain + (1 - Math.exp(-duration / seconds)) * (target - this.gain);
    for (let i = 0; i < output.length; i++) {
      const gain = enabled[0] ? this.gain + (nextGain - this.gain) * ((i + 1) / output.length) : 1;
      output[i] = (signal?.[i] ?? 0) * gain;
    }
    this.gain = enabled[0] ? nextGain : 1;
    return true;
  }
}

registerProcessor('vibekord-microphone-gain', MicrophoneGainProcessor);
