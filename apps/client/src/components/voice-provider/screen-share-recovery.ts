import type { TLeagueCaptureTarget } from '@sharkord/shared';

export const SCREEN_SHARE_GRACE_MS = 5000;
export const LEAGUE_SHARE_GRACE_MS = 15000;
const POLL_MS = 1500;

type TRecoveryOptions = {
  track: MediaStreamTrack;
  audioTracks: MediaStreamTrack[];
  getTarget?: (
    currentSourceId?: string
  ) => Promise<TLeagueCaptureTarget | null>;
  capture: (id: string) => Promise<MediaStreamTrack>;
  replace: (track: MediaStreamTrack) => Promise<void>;
  onTrackChanged: (previous: MediaStreamTrack, next: MediaStreamTrack) => void;
  onExpired: () => void;
  onError: (error: unknown) => void;
};

// Keep the existing producer alive across an ended source. No polling, capture
// or audio is allowed to outlive the share's owner.
export const maintainScreenShare = (options: TRecoveryOptions) => {
  let track = options.track;
  let stopped = false;
  let lostAt: number | undefined;
  let captureId: number | undefined;
  let sourceId: string | undefined;
  let league = false;
  let followAvailable = !!options.getTarget;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  const audioStates = new Map<MediaStreamTrack, boolean>();

  const cancelTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const restoreAudio = () => {
    for (const [audio, enabled] of audioStates) {
      if (audio.readyState === 'live') audio.enabled = enabled;
    }
    audioStates.clear();
  };
  const stop = () => {
    stopped = true;
    cancelTimer();
    clearTimeout(pollTimer);
    track.removeEventListener('ended', onEnded);
    // Do not restore audio when capture is being stopped.
    audioStates.clear();
  };
  const expire = () => {
    if (stopped) return;
    stop();
    options.onExpired();
  };
  const armDeadline = () => {
    if (lostAt === undefined || stopped) return;
    cancelTimer();
    const deadline =
      lostAt + (league ? LEAGUE_SHARE_GRACE_MS : SCREEN_SHARE_GRACE_MS);
    timer = setTimeout(expire, Math.max(0, deadline - Date.now()));
  };
  const markLost = () => {
    if (stopped || lostAt !== undefined) return;
    lostAt = Date.now();
    // If the image disappears, do not continue broadcasting system audio alone.
    for (const audio of options.audioTracks) {
      audioStates.set(audio, audio.enabled);
      audio.enabled = false;
    }
    armDeadline();
  };
  function onEnded() {
    markLost();
  }
  const markRecovered = () => {
    lostAt = undefined;
    cancelTimer();
    restoreAudio();
  };
  const poll = async () => {
    if (stopped || !options.getTarget) return;
    let next: MediaStreamTrack | undefined;
    try {
      const target = await options.getTarget(sourceId);
      if (stopped) return;
      if (!target) {
        // No local opt-in (or it was revoked). Never reacquire automatically.
        followAvailable = false;
        if (league) {
          league = false;
          armDeadline();
        }
        return;
      }
      if (captureId === undefined) {
        captureId = target.captureId;
        sourceId = target.initialSourceId;
        league = true;
        armDeadline();
      }
      if (target.captureId !== captureId) {
        followAvailable = false;
        league = false;
        armDeadline();
        return;
      }
      if (!target.verified) return;
      // An ended track whose original window still exists may mean that the
      // user stopped capture using OS controls. Do not silently restart it.
      if (
        track.readyState === 'ended' &&
        sourceId &&
        target.sourceIds.includes(sourceId)
      ) {
        followAvailable = false;
        league = false;
        markLost();
        armDeadline();
        return;
      }
      if (target.sourceId === null) {
        if (!sourceId || !target.sourceIds.includes(sourceId)) markLost();
      } else if (target.sourceId === sourceId && track.readyState === 'live') {
        if (lostAt !== undefined) markRecovered();
      } else {
        next = await options.capture(target.sourceId);
        if (stopped || next.readyState !== 'live') return;
        // Revalidate after opening the window, before any frames are sent.
        const confirmed = await options.getTarget(sourceId);
        if (
          stopped ||
          !confirmed?.verified ||
          confirmed.captureId !== captureId ||
          confirmed.sourceId !== target.sourceId ||
          !confirmed.sourceIds.includes(target.sourceId) ||
          String(next.readyState) !== 'live'
        )
          return;
        await options.replace(next);
        if (stopped) return;
        const previous = track;
        previous.removeEventListener('ended', onEnded);
        track = next;
        next = undefined;
        sourceId = target.sourceId;
        track.addEventListener('ended', onEnded);
        options.onTrackChanged(previous, track);
        previous.stop();
        markRecovered();
        if (String(track.readyState) === 'ended') markLost();
      }
    } catch (error) {
      if (!stopped) options.onError(error);
    } finally {
      next?.stop();
      if (!stopped && followAvailable) {
        pollTimer = setTimeout(poll, POLL_MS);
      }
    }
  };

  track.addEventListener('ended', onEnded);
  if (track.readyState === 'ended') markLost();
  if (options.getTarget) void poll();
  return stop;
};
