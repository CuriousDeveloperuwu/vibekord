// Standalone diagnostic only. Can also be pasted into a receiver's DevTools
// snippet; no production hooks, recording, microphone access or network calls.
(() => {
  const tones = [500, 1000];
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const median = values => {
    const sorted = values.slice().sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  // Retain only Opus rtpmap/fmtp, not ICE credentials, addresses, fingerprints,
  // SSRCs, stream IDs or unrelated SDP. Payload types are scoped to m-sections.
  function opusSdp(sdp) {
    return String(sdp ?? '').split(/(?=^m=)/m).filter(s => /^m=audio\s/.test(s))
      .flatMap(section => {
        const lines = section.split(/\r?\n/);
        return lines.flatMap(line => {
          const match = /^a=rtpmap:(\d+)\s+opus\/(\d+)(?:\/(\d+))?$/i.exec(line);
          if (!match) return [];
          const fmtp = lines.find(l => l.startsWith(`a=fmtp:${match[1]} `));
          return [{ payloadType: Number(match[1]), clockRate: Number(match[2]),
            channels: match[3] ? Number(match[3]) : null,
            fmtp: fmtp?.slice(`a=fmtp:${match[1]} `.length) ?? null }];
        });
      });
  }
  // Diagnostic experiment only: receiver's answer requests stereo. Preserve
  // the other FMTP fields and every other media section. Never use in the app.
  function requestStereo(sdp) {
    const newline = sdp.includes('\r\n') ? '\r\n' : '\n';
    return sdp.split(/(?=^m=)/m).map(section => {
      if (!/^m=audio\s/.test(section)) return section;
      const lines = section.split(/\r?\n/);
      for (const codec of opusSdp(section)) {
        const prefix = `a=fmtp:${codec.payloadType} `;
        const index = lines.findIndex(line => line.startsWith(prefix));
        if (index >= 0) {
          const params = lines[index].slice(prefix.length).split(';').map(s => s.trim())
            .filter(s => s && !/^stereo\s*=/i.test(s));
          lines[index] = prefix + [...params, 'stereo=1'].join(';');
        } else {
          const rtpmap = lines.findIndex(line => line.startsWith(`a=rtpmap:${codec.payloadType} `));
          lines.splice(rtpmap + 1, 0, prefix + 'stereo=1');
        }
      }
      return lines.join(newline);
    }).join('');
  }
  // Values are dBFS spectral peaks, not encoded channel counts. An explicit
  // speakers upmix duplicates genuinely mono audio; folded stereo is detected
  // by the two tones appearing on both channels rather than by SDP metadata.
  function classify(samples, mode) {
    if (!['mono', 'stereo'].includes(mode) || samples.length < 5 ||
      samples.some(s => s.length !== 4 || !s.every(finite))) return { result: 'inconclusive' };
    const [left500, left1000, right500, right1000] = [0, 1, 2, 3].map(i => median(samples.map(s => s[i])));
    const levels = { left500, left1000, right500, right1000 };
    const present = level => level >= -45;
    const isolated = (wanted, unwanted) => present(wanted) && wanted - unwanted >= 15;
    const pass = s => mode === 'mono'
      ? isolated(s[0], s[1]) && isolated(s[2], s[3]) && Math.abs(s[0] - s[2]) <= 6
      : isolated(s[0], s[1]) && isolated(s[3], s[2]) && s[0] - s[2] >= 15 && s[3] - s[1] >= 15;
    const passingSamples = samples.filter(pass).length;
    return { result: passingSamples >= Math.ceil(samples.length * 0.9) ? 'pass' : 'fail',
      levels, passingSamples, sampleCount: samples.length };
  }
  async function measureDecodedTrack(track, mode, context) {
    if (track?.kind !== 'audio' || track.readyState !== 'live') throw Error('A live receiver audio track is required');
    const ownContext = !context;
    context ??= new AudioContext();
    let source, upmix, split, left, right, silent;
    try {
      // Do not change the original track, its enabled state, playback device or
      // app volume. Connect only through zero gain to keep the graph clocked.
      await Promise.race([context.resume(), sleep(3000).then(() => { if (context.state !== 'running') throw Error('AudioContext suspended; activate the page first'); })]);
      if (context.state !== 'running') throw Error('AudioContext not running');
      source = context.createMediaStreamSource(new MediaStream([track]));
      upmix = context.createGain();
      upmix.channelCount = 2;
      upmix.channelCountMode = 'explicit';
      upmix.channelInterpretation = 'speakers';
      split = context.createChannelSplitter(2);
      left = context.createAnalyser(); right = context.createAnalyser();
      silent = context.createGain(); silent.gain.value = 0;
      source.connect(upmix); upmix.connect(split);
      split.connect(left, 0); split.connect(right, 1);
      left.connect(silent); right.connect(silent); silent.connect(context.destination);
      for (const node of [left, right]) { node.fftSize = 4096; node.smoothingTimeConstant = 0; }
      const data = new Float32Array(left.frequencyBinCount);
      function peaks(node) {
        node.getFloatFrequencyData(data);
        return tones.map(hz => {
          const bin = Math.round(hz * node.fftSize / context.sampleRate);
          return Math.max(-120, ...data.slice(Math.max(0, bin - 2), bin + 3));
        });
      }
      await sleep(1200);
      const samples = [];
      for (let i = 0; i < 10; i++) {
        if (track.readyState !== 'live' || context.state !== 'running' || document.hidden)
          throw Error('Track ended, audio context suspended or page hidden');
        samples.push([...peaks(left), ...peaks(right)]);
        await sleep(200);
      }
      return { ...classify(samples, mode), trackChannels: track.getSettings().channelCount ?? null,
        analysisSampleRate: context.sampleRate };
    } finally {
      for (const node of [source, upmix, split, left, right, silent]) node?.disconnect();
      if (ownContext) await context.close();
    }
  }
  // A deterministic, low-level PCM signal usable in OBS or as a browser source.
  function makeWav(mode, seconds = 20) {
    const channels = mode === 'mono' ? 1 : 2, rate = 48000, frames = rate * seconds;
    const bytes = new ArrayBuffer(44 + frames * channels * 2), view = new DataView(bytes);
    const tag = (at, str) => [...str].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
    tag(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); tag(8, 'WAVE');
    tag(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, channels, true); view.setUint32(24, rate, true);
    view.setUint32(28, rate * channels * 2, true); view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true); tag(36, 'data'); view.setUint32(40, bytes.byteLength - 44, true);
    for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) {
      const fade = Math.min(1, i / 480, (frames - 1 - i) / 480);
      view.setInt16(44 + (i * channels + c) * 2, Math.round(8192 * fade * Math.sin(2 * Math.PI * tones[c] * i / rate)), true);
    }
    return bytes;
  }
  globalThis.vibekordOpusAudit = { opusSdp, requestStereo, classify, measureDecodedTrack, makeWav };
})();
