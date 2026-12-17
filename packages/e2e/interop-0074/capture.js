// Test-only capture boundary. No real microphone, camera, screen or portal.
(() => {
  if (!navigator.mediaDevices) return;
  const devices = navigator.mediaDevices;
  const contexts = new Set();
  const display = { deny: false, requested: 0, denied: 0, produced: 0 };
  const nativeGet = devices.getUserMedia.bind(devices);
  function generatedAudio(stereo) {
    const context = new AudioContext({ sampleRate: 48000 });
    contexts.add(context);
    const destination = context.createMediaStreamDestination();
    destination.channelCount = stereo ? 2 : 1;
    const merger = context.createChannelMerger(stereo ? 2 : 1);
    merger.connect(destination);
    for (const [channel, hz] of (stereo ? [500, 1000] : [500]).entries()) {
      const oscillator = context.createOscillator(), gain = context.createGain();
      oscillator.frequency.value = hz;
      gain.gain.value = 0.25;
      oscillator.connect(gain); gain.connect(merger, 0, channel);
      oscillator.start();
    }
    const track = destination.stream.getAudioTracks()[0];
    const close = () => { if (contexts.delete(context)) void context.close(); };
    const timer = setInterval(() => {
      if (track.readyState === 'ended') { clearInterval(timer); close(); }
    }, 100);
    return { track, context, close };
  }
  async function resume(context) {
    let timer;
    try {
      await Promise.race([context.resume(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Generated audio context suspended')), 5000);
      })]);
      if (context.state !== 'running') throw Error('Generated audio context not running');
    } finally { clearTimeout(timer); }
  }
  devices.getUserMedia = async constraints => {
    // Do not open a real camera, even if a future app requests one on login.
    if (constraints?.video) throw new DOMException('Camera not enabled in audit', 'NotAllowedError');
    if (!constraints?.audio) return nativeGet(constraints);
    const audio = generatedAudio(false);
    try { await resume(audio.context); return new MediaStream([audio.track]); }
    catch (error) { audio.track.stop(); audio.close(); throw error; }
  };
  devices.getDisplayMedia = async constraints => {
    display.requested++;
    if (display.deny) {
      display.denied++;
      throw new DOMException('Synthetic permission denial', 'NotAllowedError');
    }
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 360;
    const ctx = canvas.getContext('2d');
    let frame = 0;
    const draw = () => {
      ctx.fillStyle = frame++ % 2 ? '#202040' : '#406080';
      ctx.fillRect(0, 0, 640, 360);
    };
    draw();
    const stream = canvas.captureStream(15);
    const video = stream.getVideoTracks()[0];
    const getSettings = video.getSettings.bind(video);
    video.getSettings = () => ({ ...getSettings(), displaySurface: 'monitor' });
    let audio;
    try {
      if (constraints?.audio) {
        audio = generatedAudio(true);
        await resume(audio.context);
        stream.addTrack(audio.track);
      }
      // a source switch can add replacement tracks to the original stream
      const captureTracks = stream.getTracks();
      const timer = setInterval(() => {
        if (video.readyState === 'ended') {
          clearInterval(timer);
          captureTracks.forEach(track => track.stop());
          audio?.close();
        } else draw();
      }, 67);
      display.produced++;
      return stream;
    } catch (error) {
      stream.getTracks().forEach(track => track.stop());
      audio?.track.stop(); audio?.close(); throw error;
    }
  };
  window.addEventListener('pagehide', () => {
    for (const context of contexts) void context.close();
    contexts.clear();
  }, { once: true });
  globalThis.interop0074Capture = display;
})();
