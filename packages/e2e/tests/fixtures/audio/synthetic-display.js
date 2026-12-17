// Replace only the test browser's display capture boundary with generated video
// and independent left/right audio. Actual WebRTC/mediasoup/app code is intact.
(() => {
  navigator.mediaDevices.getDisplayMedia = async constraints => {
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 360;
    const drawing = canvas.getContext('2d');
    let frame = 0;
    const paint = () => {
      drawing.fillStyle = frame++ % 2 ? '#202040' : '#406080';
      drawing.fillRect(0, 0, 640, 360);
    };
    paint();
    const stream = canvas.captureStream(15);
    globalThis.vibekordDisplayAudit = stream;
    const [video] = stream.getVideoTracks();
    const getSettings = video.getSettings.bind(video);
    video.getSettings = () => ({ ...getSettings(), displaySurface: 'browser' });
    let context, oscillators = [];
    try {
      if (constraints?.audio) {
        context = new AudioContext({ sampleRate: 48000 });
        const merger = context.createChannelMerger(2);
        const destination = context.createMediaStreamDestination();
        destination.channelCount = 2;
        merger.connect(destination);
        for (const [channel, hz] of [500, 1000].entries()) {
          const oscillator = context.createOscillator(), gain = context.createGain();
          oscillator.frequency.value = hz; gain.gain.value = 0.25;
          oscillator.connect(gain); gain.connect(merger, 0, channel);
          oscillator.start(); oscillators.push(oscillator);
        }
        await context.resume();
        stream.addTrack(destination.stream.getAudioTracks()[0]);
      }
      // a source switch can add replacement tracks to the original stream
      const captureTracks = stream.getTracks();
      const timer = setInterval(() => {
        if (video.readyState === 'ended') {
          clearInterval(timer);
          oscillators.forEach(oscillator => oscillator.stop());
          captureTracks.forEach(track => track.stop());
          void context?.close();
        } else paint();
      }, 67);
      return stream;
    } catch (error) {
      stream.getTracks().forEach(track => track.stop());
      oscillators.forEach(oscillator => oscillator.stop());
      await context?.close();
      throw error;
    }
  };
})();
