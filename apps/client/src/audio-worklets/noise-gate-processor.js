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
    this.delay = new Float32Array(Math.max(1, Math.round(sampleRate * GATE_LOOKAHEAD_MS / 1000)));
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
        this.delay.fill(0);
        this.gain = 0;
        this.talkFrames = 0;
        this.speechBlocks = 0;
        this.recentDb = -70;
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    const output = outputs[0]?.[0];
    if (!output) return true;
    if (!input) {
      this.delay.fill(0);
      output.fill(0);
      return true;
    }
    if (!this.enabled) {
      output.set(input);
      return true;
    }

    let power = 0;
    let crossings = 0;
    for (let i = 0; i < input.length; i++) {
      const sample = input[i];
      power += sample * sample;
      if (i > 0 && (sample < 0) !== (input[i - 1] < 0)) crossings++;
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
      output[i] = this.delay[this.cursor] * this.gain;
      this.delay[this.cursor] = input[i];
      this.cursor = (this.cursor + 1) % this.delay.length;
    }
    return true;
  }
}

registerProcessor('sharkord-noise-gate', NoiseGateProcessor);
