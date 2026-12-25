const GATE_LOOKAHEAD_MS = 15;
const GATE_OPEN_MS = 4;
const GATE_CLOSE_MS = 18;

class NoiseGateProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.enabled = true;
    this.thresholdDb = -48;
    this.holdMs = 220;
    this.gain = 0;
    this.talkFrames = 0;
    this.speechBlocks = 0;
    this.recentDb = -70;
    this.delayLength = Math.max(1, Math.round(sampleRate * GATE_LOOKAHEAD_MS / 1000));
    this.delays = [new Float32Array(this.delayLength)];
    this.cursor = 0;

    this.port.onmessage = ({ data }) => {
      if (!data || data.type !== 'config') return;
      if (typeof data.thresholdDb === 'number' && Number.isFinite(data.thresholdDb)) {
        this.thresholdDb = Math.max(-70, Math.min(0, data.thresholdDb));
      }
      if (typeof data.holdMs === 'number' && Number.isFinite(data.holdMs)) {
        this.holdMs = Math.max(0, Math.min(1000, data.holdMs));
      }
      if (typeof data.enabled === 'boolean' && this.enabled !== data.enabled) {
        this.enabled = data.enabled;
        this.clearDelays();
        this.gain = 0;
        this.talkFrames = 0;
        this.speechBlocks = 0;
        this.recentDb = -70;
      }
    };
  }

  clearDelays() {
    for (const delay of this.delays) delay.fill(0);
  }

  process(inputs, outputs) {
    const signals = inputs[0] ?? [];
    const channels = outputs[0] ?? [];
    const output = channels[0];
    if (!output) return true;
    if (!signals.length) {
      this.clearDelays();
      for (const channel of channels) channel.fill(0);
      return true;
    }
    if (!this.enabled) {
      channels.forEach((channel, index) => channel.set(signals[index] ?? signals[0]));
      return true;
    }

    while (this.delays.length < channels.length) {
      this.delays.push(new Float32Array(this.delayLength));
    }

    // the loudest channel opens the gate for all of them
    let input = signals[0];
    let power = -1;
    for (const signal of signals) {
      let channelPower = 0;
      for (let i = 0; i < signal.length; i++) channelPower += signal[i] * signal[i];
      if (channelPower > power) {
        power = channelPower;
        input = signal;
      }
    }
    let crossings = 0;
    for (let i = 1; i < input.length; i++) {
      if ((input[i] < 0) !== (input[i - 1] < 0)) crossings++;
    }
    const duration = input.length / sampleRate;
    const db = 10 * Math.log10(Math.max(1e-14, power / input.length));
    const crossingsPerSecond = crossings / duration;

    // short, voiced rises can open below the manual threshold
    const voicedRise = db >= this.thresholdDb - 9 && db >= this.recentDb + 5 &&
      crossingsPerSecond >= 100 && crossingsPerSecond <= 6500;
    this.speechBlocks = voicedRise ? this.speechBlocks + 1 : 0;
    const response = 1 - Math.exp(-duration / 0.15);
    this.recentDb += response * (Math.max(-80, db) - this.recentDb);

    if (db >= this.thresholdDb || this.speechBlocks >= 2 ||
      (this.talkFrames > 0 && db >= this.thresholdDb - 6)) {
      this.talkFrames = Math.round(this.holdMs * sampleRate / 1000);
    } else {
      this.talkFrames = Math.max(0, this.talkFrames - output.length);
    }

    const open = this.talkFrames > 0 || db >= this.thresholdDb || this.speechBlocks >= 2;
    const step = 1000 / ((open ? GATE_OPEN_MS : GATE_CLOSE_MS) * sampleRate);
    for (let i = 0; i < output.length; i++) {
      this.gain = open ? Math.min(1, this.gain + step) : Math.max(0, this.gain - step);
      for (let channel = 0; channel < channels.length; channel++) {
        const delay = this.delays[channel];
        channels[channel][i] = delay[this.cursor] * this.gain;
        delay[this.cursor] = (signals[channel] ?? signals[0])[i];
      }
      this.cursor = (this.cursor + 1) % this.delayLength;
    }
    return true;
  }
}

registerProcessor('sharkord-noise-gate', NoiseGateProcessor);
