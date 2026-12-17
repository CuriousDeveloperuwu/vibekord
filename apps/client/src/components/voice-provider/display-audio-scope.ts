const getDisplayAudioHints = (requested: boolean, desktop: boolean) => {
  // the trusted desktop picker routes audio itself
  if (desktop) return {};

  return {
    systemAudio: requested ? 'include' : 'exclude',
    windowAudio: 'exclude'
  } as const;
};

const filterDisplayAudio = (
  capture: MediaStream,
  requested: boolean,
  desktop: boolean
) => {
  if (requested && desktop) return;

  const [video] = capture.getVideoTracks();
  const settings = video?.getSettings();
  const surface = settings?.displaySurface;

  // a web picker can grant tab or monitor audio. Native window audio is
  // ambiguous: Chromium may offer system audio instead of application audio.
  if (requested && (surface === 'monitor' || surface === 'browser')) {
    return;
  }

  for (const track of capture.getAudioTracks()) {
    capture.removeTrack(track);
    track.stop();
  }
};

export { filterDisplayAudio, getDisplayAudioHints };
