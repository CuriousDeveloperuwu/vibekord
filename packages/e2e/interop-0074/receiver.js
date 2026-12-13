// Analyze exactly one actual receiver element, not sender SDP or a local fixture.
(() => {
  function target(selector, kind) {
    const elements = [...document.querySelectorAll(selector)].filter(element => {
      const stream = element.srcObject;
      return stream instanceof MediaStream && stream.getTracks().some(track =>
        track.kind === kind && track.readyState === 'live');
    });
    if (elements.length !== 1) return null;
    const element = elements[0], stream = element.srcObject;
    const tracks = stream.getTracks().filter(track => track.kind === kind && track.readyState === 'live');
    return tracks.length === 1 ? { element, stream, track: tracks[0] } : null;
  }
  const current = ({ element, stream, track }) => element.isConnected &&
    element.srcObject === stream && stream.getTracks().includes(track) && track.readyState === 'live';
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  globalThis.interop0074Receiver = {
    ready(selector, kind) {
      const input = target(selector, kind);
      return !!input && !input.track.muted && !input.element.paused;
    },
    async audio(selector, mode) {
      const input = target(selector, 'audio');
      if (!input || input.element.muted || input.element.paused || input.element.volume <= 0)
        throw Error('Receiver audio not playing');
      const result = await globalThis.vibekordOpusAudit.measureDecodedTrack(input.track, mode);
      if (!current(input) || input.element.muted || input.element.paused || input.element.volume <= 0)
        throw Error('Receiver audio changed during measurement');
      return result;
    },
    async video(selector) {
      const input = target(selector, 'video');
      if (!input || input.element.paused || !input.element.videoWidth) throw Error('Receiver video not playing');
      // Actual displayed frame callbacks; reject a stopped/replaced track.
      if (typeof input.element.requestVideoFrameCallback !== 'function') throw Error('Video frame callback unavailable');
      const count = await new Promise(resolve => {
        let frames = 0, handle;
        const sample = () => { frames++; handle = input.element.requestVideoFrameCallback(sample); };
        handle = input.element.requestVideoFrameCallback(sample);
        setTimeout(() => { input.element.cancelVideoFrameCallback(handle); resolve(frames); }, 2000);
      });
      if (!current(input) || document.hidden || input.element.paused) throw Error('Receiver video changed');
      return { displayedFrames: count, result: count >= 5 ? 'pass' : 'fail' };
    },
    async absent(selector, kind) {
      // A receiver may keep an ended element around. Check for any live track,
      // not merely failure to select one unique element.
      for (let i = 0; i < 10; i++) {
        if ([...document.querySelectorAll(selector)].some(element =>
          element.srcObject instanceof MediaStream && element.srcObject.getTracks().some(track =>
            track.kind === kind && track.readyState === 'live'))) return false;
        await wait(100);
      }
      return true;
    }
  };
})();
