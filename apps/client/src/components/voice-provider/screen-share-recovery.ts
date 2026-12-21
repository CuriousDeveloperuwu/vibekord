import type { TLeagueCaptureTarget, TSourceLossState } from '@sharkord/shared';

export const SCREEN_SHARE_GRACE_MS = 10000;
export const LEAGUE_SHARE_GRACE_MS = 20000;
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
  onFollowChanged?: (active: boolean) => void;
  onExpired: () => void;
  onLossChanged?: (state: TSourceLossState | null) => void;
  onError: (error: unknown) => void;
};

// Keep the existing producer alive across an ended source. No polling, capture
// or audio is allowed to outlive the share's owner.
export const maintainScreenShare = (options: TRecoveryOptions) => {
  let track = options.track;
  let stopped = false;
  let lostAt: number | undefined;
  let extendedUntil = 0;
  let captureId: number | undefined;
  let sourceId: string | undefined;
  let league = false;
  let leagueGame = false;
  let suppressedVideo:
    { track: MediaStreamTrack; enabled: boolean } | undefined;
  let followAvailable = !!options.getTarget;
  let suspended = false;
  let polling: Promise<void> | undefined;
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
    if (stopped) return;
    stopped = true;
    followAvailable = false;
    if (league) options.onFollowChanged?.(false);
    league = false;
    cancelTimer();
    options.onLossChanged?.(null);
    clearTimeout(pollTimer);
    detach(track);
    // Do not restore audio when capture is being stopped.
    audioStates.clear();
    suppressedVideo = undefined;
  };
  const expire = () => {
    if (stopped) return;
    stop();
    options.onExpired();
  };
  const armDeadline = () => {
    if (lostAt === undefined || stopped) return;
    cancelTimer();
    const now = Date.now();
    const leagueUntil = lostAt + SCREEN_SHARE_GRACE_MS;
    if (leagueGame && now < leagueUntil) {
      options.onLossChanged?.({ deadline: leagueUntil, leagueWaiting: true });
      timer = setTimeout(armDeadline, leagueUntil - now);
      return;
    }
    const deadline = Math.max(
      extendedUntil,
      lostAt + (leagueGame ? LEAGUE_SHARE_GRACE_MS : SCREEN_SHARE_GRACE_MS)
    );
    options.onLossChanged?.({ deadline, leagueWaiting: false });
    timer = setTimeout(expire, Math.max(0, deadline - now));
  };
  // Revoking automatic follow preserves the selected live track, but never
  // cancels the normal source-loss deadline or restores an unverified image.
  const disableFollow = () => {
    followAvailable = false;
    clearTimeout(pollTimer);
    if (league) options.onFollowChanged?.(false);
    league = false;
    leagueGame = false;
    armDeadline();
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
  const suppressUnverifiedVideo = () => {
    if (!suppressedVideo && track.readyState === 'live') {
      suppressedVideo = { track, enabled: track.enabled };
      track.enabled = false;
    }
    markLost();
  };
  const markRecovered = () => {
    if (suppressedVideo?.track === track && track.readyState === 'live') {
      track.enabled = suppressedVideo.enabled;
    }
    suppressedVideo = undefined;
    lostAt = undefined;
    extendedUntil = 0;
    cancelTimer();
    options.onLossChanged?.(null);
    restoreAudio();
  };
  function onMute() {
    markLost();
  }
  function onUnmute() {
    if (
      !followAvailable &&
      !suppressedVideo &&
      track.readyState === 'live' &&
      lostAt !== undefined
    )
      markRecovered();
  }
  function attach(value: MediaStreamTrack) {
    value.addEventListener('ended', onEnded);
    value.addEventListener('mute', onMute);
    value.addEventListener('unmute', onUnmute);
  }
  function detach(value: MediaStreamTrack) {
    value.removeEventListener('ended', onEnded);
    value.removeEventListener('mute', onMute);
    value.removeEventListener('unmute', onUnmute);
  }
  const poll = async () => {
    if (stopped || suspended || !followAvailable || !options.getTarget) return;
    let next: MediaStreamTrack | undefined;
    try {
      const target = await options.getTarget(sourceId);
      if (stopped || suspended || !followAvailable) return;
      if (
        !target ||
        (captureId !== undefined && target.captureId !== captureId)
      ) {
        // No local opt-in, or a stale/revoked lease. Never reacquire automatically.
        disableFollow();
        return;
      }
      if (!target.verified) return;
      const wasLeagueGame = leagueGame;
      leagueGame = target.previousRole !== 'client';
      if (wasLeagueGame !== leagueGame && lostAt !== undefined) armDeadline();
      if (captureId === undefined) {
        captureId = target.captureId;
        sourceId = target.initialSourceId;
        league = true;
        options.onFollowChanged?.(true);
        armDeadline();
      }
      // An ended track whose original window still exists may mean that the
      // user stopped capture using OS controls. Do not silently restart it.
      if (
        track.readyState === 'ended' &&
        sourceId &&
        target.sourceIds.includes(sourceId)
      ) {
        markLost();
        disableFollow();
        return;
      }
      // An enumerated but unverified/missing old window must not keep sending
      // a live image (e.g. a recycled native handle) while we recover.
      if (!sourceId || !target.sourceIds.includes(sourceId)) {
        suppressUnverifiedVideo();
      }
      if (
        target.sourceId === null ||
        !target.sourceIds.includes(target.sourceId)
      ) {
        return;
      } else if (target.sourceId === sourceId && track.readyState === 'live') {
        if (lostAt !== undefined && !track.muted) markRecovered();
      } else {
        next = await options.capture(target.sourceId);
        if (
          stopped ||
          suspended ||
          !followAvailable ||
          next.readyState !== 'live'
        )
          return;
        // Revalidate after opening the window, before any frames are sent.
        const confirmed = await options.getTarget(sourceId);
        if (
          stopped ||
          suspended ||
          !followAvailable ||
          !confirmed?.verified ||
          confirmed.captureId !== captureId ||
          confirmed.sourceId !== target.sourceId ||
          !confirmed.sourceIds.includes(target.sourceId) ||
          String(next.readyState) !== 'live'
        )
          return;
        if (
          track.readyState === 'ended' &&
          sourceId &&
          confirmed.sourceIds.includes(sourceId)
        ) {
          markLost();
          disableFollow();
          return;
        }
        await options.replace(next);
        if (stopped) return;
        const previous = track;
        detach(previous);
        track = next;
        next = undefined;
        sourceId = target.sourceId;
        attach(track);
        // Once replaceTrack has committed, keep that track even if follow was
        // disabled while the replacement was in flight. Future switches stop.
        try {
          options.onTrackChanged(previous, track);
        } finally {
          previous.stop();
          markRecovered();
        }
        if (String(track.readyState) === 'ended') markLost();
      }
    } catch (error) {
      if (!stopped && followAvailable) options.onError(error);
    } finally {
      next?.stop();
      if (!stopped && !suspended && followAvailable) {
        pollTimer = setTimeout(runPoll, POLL_MS);
      }
    }
  };

  const runPoll = () => {
    polling = poll().finally(() => {
      polling = undefined;
    });
  };
  // Serialize a manual replacement with any already-running automatic replaceTrack.
  // Source-loss deadlines continue while the picker or replacement is pending.
  const suspend = async () => {
    suspended = true;
    clearTimeout(pollTimer);
    await polling;
    return () => {
      if (stopped) return;
      suspended = false;
      if (followAvailable) pollTimer = setTimeout(runPoll, POLL_MS);
    };
  };
  attach(track);
  if (track.readyState === 'ended' || track.muted) markLost();
  if (options.getTarget) runPoll();
  const wait = () => {
    if (stopped || lostAt === undefined) return;
    if (leagueGame && Date.now() < lostAt + SCREEN_SHARE_GRACE_MS) return;
    extendedUntil = Date.now() + SCREEN_SHARE_GRACE_MS;
    armDeadline();
  };
  return Object.assign(stop, { disableFollow, suspend, wait, stopNow: expire });
};
