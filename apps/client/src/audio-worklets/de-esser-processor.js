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
    // one filter state per channel, the detector and the reduction are linked
    this.z1 = [];
    this.z2 = [];
    this.bands = [];
    this.fullPower = 0;
    this.bandPower = 0;
    this.reduction = 0;
    this.detect = 1 - Math.exp(-1 / (0.008 * sampleRate));
    this.attack = 1 - Math.exp(-1 / (0.003 * sampleRate));
    this.release = 1 - Math.exp(-1 / (0.06 * sampleRate));
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    const channels = Math.min(input?.length ?? 0, output?.length ?? 0);
    if (!channels) return true;

    const maximumReduction = 1 - 10 ** (-parameters.reductionDb[0] / 20);
    for (let i = 0; i < output[0].length; i++) {
      let fullPower = 0;
      let bandPower = 0;
      for (let channel = 0; channel < channels; channel++) {
        const sample = input[channel][i];
        const band = this.b0 * sample + (this.z1[channel] ?? 0);
        this.z1[channel] = (this.z2[channel] ?? 0) - this.a1 * band;
        this.z2[channel] = -this.b0 * sample - this.a2 * band;
        this.bands[channel] = band;
        fullPower += sample * sample;
        bandPower += band * band;
      }
      this.fullPower += this.detect * (fullPower / channels - this.fullPower);
      this.bandPower += this.detect * (bandPower / channels - this.bandPower);

      // require both audible band energy and a high proportion of treble
      const proportion = this.bandPower / Math.max(this.fullPower, 1e-12);
      const activity = Math.max(0, Math.min(1, (proportion - 0.15) / 0.45));
      const target = this.bandPower > 1e-5 ? activity * maximumReduction : 0;
      const speed = target > this.reduction ? this.attack : this.release;
      this.reduction += speed * (target - this.reduction);
      for (let channel = 0; channel < channels; channel++) {
        const sample = input[channel][i];
        output[channel][i] = maximumReduction === 0 ? sample : sample - this.bands[channel] * this.reduction;
      }
    }
    return true;
  }
}

registerProcessor('vibekord-de-esser', DeEsserProcessor);
