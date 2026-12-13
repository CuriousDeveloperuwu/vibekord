// Test-only receiver probe. Never attach it to a real conversation.
(() => {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const db = value => 20 * Math.log10(Math.max(1e-6, value));
  function getElement(selector) {
    const elements = [...document.querySelectorAll(selector)].filter(element =>
      element instanceof HTMLAudioElement && element.srcObject instanceof MediaStream &&
      element.srcObject.getAudioTracks().length === 1 &&
      element.srcObject.getAudioTracks()[0].readyState === 'live');
    if (elements.length !== 1) throw Error('Expected exactly one live receiver audio element');
    return elements[0];
  }
  async function measureSilence(track, stillCurrent) {
    const context = new AudioContext();
    let source, splitter, left, right, silent;
    try {
      await Promise.race([context.resume(), sleep(3000)]);
      if (context.state !== 'running') throw Error('Receiver AudioContext did not start');
      source = context.createMediaStreamSource(new MediaStream([track]));
      splitter = context.createChannelSplitter(2);
      left = context.createAnalyser(); right = context.createAnalyser();
      left.fftSize = right.fftSize = 4096;
      silent = context.createGain(); silent.gain.value = 0;
      source.connect(splitter); splitter.connect(left, 0); splitter.connect(right, 1);
      left.connect(silent); right.connect(silent); silent.connect(context.destination);
      const data = new Float32Array(4096);
      let maxRmsDbfs = -120, maxPeakDbfs = -120;
      await sleep(1200);
      for (let i = 0; i < 10; i++) {
        if (!stillCurrent() || track.readyState !== 'live' || context.state !== 'running' || document.hidden)
          throw Error('Receiver track or page changed during silence measurement');
        for (const analyser of [left, right]) {
          analyser.getFloatTimeDomainData(data);
          let power = 0, peak = 0;
          for (const sample of data) { power += sample * sample; peak = Math.max(peak, Math.abs(sample)); }
          maxRmsDbfs = Math.max(maxRmsDbfs, db(Math.sqrt(power / data.length)));
          maxPeakDbfs = Math.max(maxPeakDbfs, db(peak));
        }
        await sleep(200);
      }
      return { result: maxRmsDbfs <= -55 && maxPeakDbfs <= -40 ? 'pass' : 'fail',
        maxRmsDbfs, maxPeakDbfs, sampleCount: 10 };
    } finally {
      for (const node of [source, splitter, left, right, silent]) node?.disconnect();
      await context.close();
    }
  }
  globalThis.vibekordAudioAudit0070 = {
    ready(selector) {
      try { return !!getElement(selector); } catch { return false; }
    },
    async measure(selector, mode) {
      const element = getElement(selector);
      const stream = element.srcObject, track = stream.getAudioTracks()[0];
      const current = () => element.isConnected && element.srcObject === stream &&
        stream.getAudioTracks()[0] === track && track.readyState === 'live';
      const before = { muted: element.muted, volume: element.volume, paused: element.paused };
      const result = mode === 'silence' ? await measureSilence(track, current) :
        await globalThis.vibekordOpusAudit.measureDecodedTrack(track, mode);
      if (!current()) throw Error('Receiver element or track changed while measuring');
      const after = { muted: element.muted, volume: element.volume, paused: element.paused };
      if (Object.keys(before).some(key => before[key] !== after[key]))
        throw Error('Receiver playback state changed while measuring');
      return { ...result, playback: after };
    }
  };
})();
