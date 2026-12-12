class DeEsserProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'reductionDb', defaultValue: 0, minValue: 0, maxValue: 12, automationRate: 'k-rate' }
    ];
  }

  constructor() {
    super();
    const frequency = Math.min(6500, sampleRate * 0.35);
    const omega = (2 * Math.PI * frequency) / sampleRate;
    const alpha = Math.sin(omega) / 2.4;
    this.b0 = alpha / (1 + alpha);
    this.a1 = (-2 * Math.cos(omega)) / (1 + alpha);
    this.a2 = (1 - alpha) / (1 + alpha);
    this.z1 = 0;
    this.z2 = 0;
    this.fullPower = 0;
    this.bandPower = 0;
    this.reduction = 0;
    this.detect = 1 - Math.exp(-1 / (0.008 * sampleRate));
    this.attack = 1 - Math.exp(-1 / (0.003 * sampleRate));
    this.release = 1 - Math.exp(-1 / (0.06 * sampleRate));
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0]?.[0];
    const output = outputs[0]?.[0];
    if (!input || !output) return true;

    const maximumReduction = 1 - 10 ** (-parameters.reductionDb[0] / 20);
    for (let i = 0; i < output.length; i++) {
      const sample = input[i];
      const band = this.b0 * sample + this.z1;
      this.z1 = this.z2 - this.a1 * band;
      this.z2 = -this.b0 * sample - this.a2 * band;
      this.fullPower += this.detect * (sample * sample - this.fullPower);
      this.bandPower += this.detect * (band * band - this.bandPower);

      // require both audible band energy and a high proportion of treble
      const proportion = this.bandPower / Math.max(this.fullPower, 1e-12);
      const activity = Math.max(0, Math.min(1, (proportion - 0.15) / 0.45));
      const target = this.bandPower > 1e-5 ? activity * maximumReduction : 0;
      const speed = target > this.reduction ? this.attack : this.release;
      this.reduction += speed * (target - this.reduction);
      output[i] = maximumReduction === 0 ? sample : sample - band * this.reduction;
    }
    return true;
  }
}

registerProcessor('vibekord-de-esser', DeEsserProcessor);
