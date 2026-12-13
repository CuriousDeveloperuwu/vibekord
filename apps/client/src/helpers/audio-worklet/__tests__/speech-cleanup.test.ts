import { describe, expect, test } from 'bun:test';
import {
  applyOptionalCapturePreferences,
  echoCancellationMatches,
  formatEchoCancellation,
  readEchoCancellation,
  speechCleanupLimits
} from '../speech-cleanup';

const fakeTrack = (echo: unknown, failEcho = false) => {
  let settings = {
    echoCancellation: echo,
    autoGainControl: false,
    noiseSuppression: true
  };
  let constraints: MediaTrackConstraints = {
    noiseSuppression: { exact: true },
    sampleRate: { ideal: 48000 }
  };
  const calls: MediaTrackConstraints[] = [];
  const track = {
    getSettings: () => settings,
    getConstraints: () => constraints,
    applyConstraints: async (next: MediaTrackConstraints) => {
      calls.push(next);
      if (failEcho && 'echoCancellation' in next)
        throw new Error('AEC unavailable');
      constraints = next;
      if (typeof next.echoCancellation === 'boolean')
        settings = { ...settings, echoCancellation: next.echoCancellation };
      if (typeof next.autoGainControl === 'boolean')
        settings = { ...settings, autoGainControl: next.autoGainControl };
    }
  } as unknown as MediaStreamTrack;
  return { track, calls };
};

describe('speech cleanup', () => {
  test('old defaults and stronger optional attenuation', () => {
    expect(speechCleanupLimits(false)).toEqual({
      speechAttenuationDb: 25,
      pauseAttenuationDb: 45
    });
    expect(speechCleanupLimits(true)).toEqual({
      speechAttenuationDb: 40,
      pauseAttenuationDb: 55
    });
  });
  test('reports real browser modes and unknown values', () => {
    for (const [value, expected] of [
      [true, 'on'],
      [false, 'off'],
      ['all', 'all'],
      ['remote-only', 'remote-only'],
      [undefined, 'unknown']
    ] as const) {
      expect(readEchoCancellation(fakeTrack(value).track)).toBe(expected);
    }
    expect(echoCancellationMatches('unknown', true)).toBe(false);
    expect(echoCancellationMatches('remote-only', true)).toBe(true);
    expect(echoCancellationMatches('off', false)).toBe(true);
    expect(formatEchoCancellation('off', true)).toContain(
      'request not applied'
    );
    expect(formatEchoCancellation('unknown', true)).toBe('AEC unverified');
  });
  test('preserves strict browser NS and capture constraints', async () => {
    const { track, calls } = fakeTrack(false);
    await applyOptionalCapturePreferences(
      track,
      { echoCancellation: true, autoGainControl: true },
      () => {}
    );
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.noiseSuppression).toEqual({ exact: true });
      expect(call.sampleRate).toEqual({ ideal: 48000 });
    }
    expect(readEchoCancellation(track)).toBe('on');
    expect(track.getSettings().autoGainControl).toBe(true);
  });
  test('AEC failure does not prevent independent AGC configuration', async () => {
    const { track, calls } = fakeTrack(false, true);
    await applyOptionalCapturePreferences(
      track,
      { echoCancellation: true, autoGainControl: true },
      () => {}
    );
    expect(calls).toHaveLength(2);
    expect(readEchoCancellation(track)).toBe('off');
    expect(track.getSettings().autoGainControl).toBe(true);
    expect(track.getSettings().noiseSuppression).toBe(true);
  });
  test('superseded capture request does not apply the second preference', async () => {
    const { track, calls } = fakeTrack(false);
    let checks = 0;
    await expect(
      applyOptionalCapturePreferences(
        track,
        { echoCancellation: true, autoGainControl: true },
        () => {
          if (++checks > 1) throw new Error('superseded');
        }
      )
    ).rejects.toThrow('superseded');
    expect(calls).toHaveLength(1);
  });
});
