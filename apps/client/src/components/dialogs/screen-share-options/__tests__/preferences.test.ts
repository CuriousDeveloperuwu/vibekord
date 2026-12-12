import { describe, expect, test } from 'bun:test';
import {
  parseScreenSharePreferences,
  selectScreenShareEngine
} from '../preferences';

describe('screen share preferences', () => {
  test('restores a validated native profile', () => {
    expect(
      parseScreenSharePreferences(
        JSON.stringify({
          engine: 'obs',
          profile: '1080p60',
          codec: 'av1',
          bitrate: 20000,
          audio: 'system',
          token: 'ignored'
        })
      )
    ).toEqual({
      engine: 'obs',
      profile: '1080p60',
      codec: 'av1',
      bitrate: 20000
    });
  });
  test('rejects invalid fields and invalid bitrate/profile combinations', () => {
    expect(
      parseScreenSharePreferences(
        '{"engine":"invalid","profile":"bogus","codec":"hevc","bitrate":20000}'
      )
    ).toEqual({});
    for (const bitrate of [0, 100001, 1500.5, '20000']) {
      expect(
        parseScreenSharePreferences(
          JSON.stringify({ profile: '720p60', bitrate })
        )
      ).toEqual({ profile: '720p60' });
    }
  });
  test('recovers from missing or corrupt storage', () => {
    for (const value of [
      null,
      'null',
      '[]',
      'broken',
      '"obs"',
      'x'.repeat(4097)
    ]) {
      expect(parseScreenSharePreferences(value)).toEqual({});
    }
  });
  test('chooses Chromium if native capture is unavailable without changing preferences', () => {
    expect(selectScreenShareEngine({}, true)).toBe('obs');
    expect(selectScreenShareEngine({ engine: 'chromium' }, true)).toBe(
      'chromium'
    );
    expect(selectScreenShareEngine({ engine: 'obs' }, false)).toBe('chromium');
    expect(selectScreenShareEngine({ engine: 'obs' }, true)).toBe('obs');
  });
});
