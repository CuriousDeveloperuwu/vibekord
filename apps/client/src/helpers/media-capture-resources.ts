type TCaptureResources = {
  streams?: readonly (MediaStream | null | undefined)[];
  tracks?: readonly (MediaStreamTrack | null | undefined)[];
  worklets?: readonly (AudioWorkletNode | null | undefined)[];
  contexts?: readonly (AudioContext | null | undefined)[];
  playback?: {
    element: HTMLAudioElement | null | undefined;
    stream: MediaStream | null | undefined;
  };
};

// Release only objects owned by the retired capture attempt. Callers retire
// their refs/generation first. Never stop a producer or a global audio lease
// here: those have separate ownership and signaling contracts.
export const releaseCaptureResources = (
  {
    streams = [],
    tracks = [],
    worklets = [],
    contexts = [],
    playback
  }: TCaptureResources,
  onError: (error: unknown) => void = (error) =>
    console.warn('Capture resource cleanup failed:', error)
): void => {
  const attempt = (release: () => void) => {
    try {
      release();
    } catch (error) {
      onError(error);
    }
  };

  const ownedTracks = new Set(tracks);
  for (const stream of new Set(streams)) {
    if (!stream) continue;
    attempt(() => {
      for (const track of stream.getTracks()) ownedTracks.add(track);
    });
  }
  // Stop input and output tracks synchronously, before any async close.
  for (const track of ownedTracks) {
    if (!track) continue;
    attempt(() => {
      if (track.readyState !== 'ended') track.stop();
    });
  }

  const element = playback?.element;
  const stream = playback?.stream;
  if (element && stream) {
    // A previous test's late cleanup must not pause/detach its replacement.
    attempt(() => {
      if (element.srcObject === stream) element.pause();
    });
    attempt(() => {
      if (element.srcObject === stream) element.srcObject = null;
    });
  }

  for (const node of new Set(worklets)) {
    if (!node) continue;
    attempt(() => {
      node.port.onmessage = null;
    });
    attempt(() => node.disconnect());
  }
  for (const context of new Set(contexts)) {
    if (!context) continue;
    attempt(() => {
      if (context.state !== 'closed') void context.close().catch(onError);
    });
  }
};
