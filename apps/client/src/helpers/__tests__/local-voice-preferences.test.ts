import { expect, test } from 'bun:test';
import {
  normalizeLocalVoicePreferences,
  streamerPreferenceKey,
  toggleStreamerPreference
} from '../local-voice-preferences-model';

test('new viewers buffer clips and see games by default', () => {
  expect(normalizeLocalVoicePreferences(undefined)).toEqual({
    clippingDisabled: false,
    disabledStreamers: [],
    hideVoiceGames: false
  });
});

test('streamer opt-out survives persistence, global toggle and different stream instances', () => {
  const key = streamerPreferenceKey('server-a', 1, 2);
  const initial = normalizeLocalVoicePreferences(undefined);
  const disabledStreamers = toggleStreamerPreference(initial, key, true);
  const persisted = normalizeLocalVoicePreferences(
    JSON.parse(
      JSON.stringify({
        ...initial,
        disabledStreamers,
        clippingDisabled: true
      })
    )
  );
  expect(persisted.disabledStreamers).toEqual([key]);
  expect({ ...persisted, clippingDisabled: false }.disabledStreamers).toEqual([
    key
  ]);
  expect(
    persisted.disabledStreamers.includes(
      streamerPreferenceKey('server-b', 1, 2)
    )
  ).toBe(false);
  expect(
    persisted.disabledStreamers.includes(
      streamerPreferenceKey('server-a', 3, 2)
    )
  ).toBe(false);
  expect(toggleStreamerPreference(persisted, key, false)).toEqual([]);
});
