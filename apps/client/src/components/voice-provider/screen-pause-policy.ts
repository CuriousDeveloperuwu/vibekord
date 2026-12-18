// A screen share and its optional audio have one per-session viewer choice.
// Store it in memory too: private browsers can reject localStorage writes.
const createScreenPauseChoices = () => {
  const choices = new Map<number, boolean>();

  return {
    begin: (remoteId: number, pauseByDefault: boolean, replacing: boolean) => {
      const paused = replacing
        ? (choices.get(remoteId) ?? pauseByDefault)
        : pauseByDefault;
      choices.set(remoteId, paused);
      return paused;
    },
    set: (remoteId: number, paused: boolean) => choices.set(remoteId, paused),
    // Audio waits for usable video, regardless of which producer arrives first.
    audioPaused: (remoteId: number, hasVideo: boolean) =>
      !hasVideo || (choices.get(remoteId) ?? true),
    clear: () => choices.clear()
  };
};

export { createScreenPauseChoices };
