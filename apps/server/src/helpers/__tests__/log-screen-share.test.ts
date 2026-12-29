import { describe, expect, test } from 'bun:test';
import { findTestLog } from '../../__tests__/setup';
import { logScreenShare } from '../log-screen-share';

const VOICE_CHANNEL_ID = 2;

describe('logScreenShare', () => {
  test('should name the user and the channel', async () => {
    await logScreenShare(1, VOICE_CHANNEL_ID, 'started');

    const entry = findTestLog('info', 'sharing their screen');

    expect(entry?.message).toContain('Test Owner started Voice');
  });

  test('should fall back to the ids', async () => {
    await logScreenShare(9999, 9999, 'stopped');

    const entry = findTestLog('info', 'sharing their screen');

    expect(entry?.message).toContain('User 9999 stopped 9999');
  });
});
