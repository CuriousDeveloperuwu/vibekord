// Browser capture DSP runs before the app AudioWorklet. The browser reports
// configuration, not the measured effectiveness of echo cancellation.
export type TCaptureDspSettings = {
  autoGainControl: boolean;
  echoCancellation: boolean;
};
export type TEchoCancellationState =
  'on' | 'off' | 'unknown' | 'all' | 'remote-only';

export const readEchoCancellation = (
  track: MediaStreamTrack
): TEchoCancellationState => {
  // Newer browsers can report a string mode; older DOM typings use boolean.
  const value: unknown = track.getSettings().echoCancellation;
  if (value === true) return 'on';
  if (value === false) return 'off';
  if (value === 'all' || value === 'remote-only') return value;
  return 'unknown';
};

export const echoCancellationMatches = (
  state: TEchoCancellationState,
  requested: boolean
) => state !== 'unknown' && (requested ? state !== 'off' : state === 'off');

export const formatEchoCancellation = (
  state: TEchoCancellationState,
  requested?: boolean
) => {
  if (state === 'unknown') return 'AEC unverified';
  const label = state === 'on' ? 'on' : state === 'off' ? 'off' : state;
  return `AEC ${label}${requested !== undefined && !echoCancellationMatches(state, requested) ? ' (request not applied)' : ''}`;
};

// A stronger attenuation limit lets the existing model remove more of what
// it estimates as unwanted sound. This is NOT a separate dereverb model or
// a guaranteed room-hall reduction. Preserve the old defaults.
export const speechCleanupLimits = (strong: boolean) =>
  strong
    ? { speechAttenuationDb: 40, pauseAttenuationDb: 55 }
    : { speechAttenuationDb: 25, pauseAttenuationDb: 45 };

// Apply capture preferences independently. An unavailable AEC/AGC preference
// must not select a different denoiser or bypass its strict NS constraints.
export const applyOptionalCapturePreferences = async (
  track: MediaStreamTrack,
  options: TCaptureDspSettings,
  ensureCurrent: () => void
) => {
  if (
    !echoCancellationMatches(
      readEchoCancellation(track),
      options.echoCancellation
    )
  ) {
    ensureCurrent();
    try {
      await track.applyConstraints({
        ...track.getConstraints(),
        echoCancellation: options.echoCancellation
      });
    } catch (error) {
      console.warn(
        'Browser echo cancellation preference could not be applied:',
        error
      );
    }
    ensureCurrent();
  }
  if (track.getSettings().autoGainControl !== options.autoGainControl) {
    ensureCurrent();
    try {
      await track.applyConstraints({
        ...track.getConstraints(),
        autoGainControl: options.autoGainControl
      });
    } catch (error) {
      console.warn('Browser auto gain preference could not be applied:', error);
    }
    ensureCurrent();
  }
};
