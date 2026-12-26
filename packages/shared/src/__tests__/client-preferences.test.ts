import { describe, expect, test } from 'bun:test';
import {
  getPreferenceForStorageKey,
  parseClientPreferences,
  patchClientPreferences,
  readClientPreferences,
  THEME_PRESETS,
  writeClientPreferences
} from '..';

const createStorage = (initial: Record<string, string> = {}) => {
  const values = new Map(Object.entries(initial));

  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    all: () => Object.fromEntries(values)
  };
};

describe('client preferences', () => {
  test('never include credentials or anything that names a server or device', () => {
    const storage = createStorage({
      'sharkord-auto-login-token': 'secret',
      'sharkord-hotkey-bridge-token': 'secret',
      'sharkord-identity': 'max',
      'sharkord-muted-channel-ids': '[1]',
      'sharkord-volume-settings': '{"user-1":40}',
      'sharkord-devices-settings':
        '{"microphoneId":"salted","stereoInput":true,"microphoneBitrate":128}',
      'vibekord-local-voice-preferences-v1':
        '{"clippingDisabled":true,"disabledStreamers":["[\\"server\\",1,2]"]}',
      'vibekord-theme': 'ocean'
    });

    expect(readClientPreferences(storage)).toEqual({
      'vibekord-theme': 'ocean',
      'vibekord-media-extras': '{"stereoInput":true,"microphoneBitrate":128}',
      'vibekord-clips': 'false'
    });
  });

  test('drop unknown settings and invalid values', () => {
    expect(
      parseClientPreferences({
        'vibekord-theme': 'hotdog',
        'sharkord-language': 'cs',
        'sharkord-disable-embeds': 'maybe',
        'sharkord-hotkey-bindings': '{"no":"list"}',
        'vibekord-media-extras': '{"microphoneBitrate":9999}',
        'sharkord-token': 'x'
      })
    ).toEqual({ 'sharkord-language': 'cs' });
    expect(parseClientPreferences('nonsense')).toEqual({});
  });

  test('written values replace those of the server and keep its own data', () => {
    const storage = createStorage({
      'sharkord-disable-embeds': 'true',
      'sharkord-identity': 'max',
      'sharkord-devices-settings':
        '{"microphoneId":"salted","stereoInput":true}',
      'vibekord-local-voice-preferences-v1':
        '{"clippingDisabled":true,"disabledStreamers":["a"]}'
    });
    const preferences = {
      'vibekord-theme': 'violet',
      'vibekord-media-extras': '{"microphoneBitrate":96}'
    };

    writeClientPreferences(storage, preferences);

    expect(storage.all()).toEqual({
      'sharkord-identity': 'max',
      'vibekord-theme': 'violet',
      'sharkord-devices-settings':
        '{"microphoneId":"salted","microphoneBitrate":96}',
      'vibekord-local-voice-preferences-v1':
        '{"clippingDisabled":false,"disabledStreamers":["a"]}'
    });
    expect(readClientPreferences(storage)).toEqual(preferences);
  });

  test('a patch without an effect returns the same object', () => {
    const current = { 'vibekord-theme': 'ocean' };

    expect(patchClientPreferences(current, { 'vibekord-theme': 'ocean' })).toBe(
      current
    );
    expect(patchClientPreferences(current, { 'sharkord-token': 'x' })).toBe(
      current
    );
    expect(patchClientPreferences(current, { 'vibekord-theme': null })).toEqual(
      {}
    );
  });

  test('storage writes map to the setting they belong to', () => {
    expect(getPreferenceForStorageKey('sharkord-devices-settings')).toBe(
      'vibekord-media-extras'
    );
    expect(getPreferenceForStorageKey('sharkord-language')).toBe(
      'sharkord-language'
    );
    expect(getPreferenceForStorageKey('sharkord-token')).toBeUndefined();
  });
});

test('every theme preset has colors', async () => {
  const css = await Bun.file(
    new URL('../../../ui/src/themes.css', import.meta.url)
  ).text();

  for (const { id } of THEME_PRESETS)
    expect(css).toContain(`[data-theme='${id}'][data-theme]`);
});
