import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const FOLDER = join(import.meta.dir, '../../../../assets/garage');

// how the first picture of a vp9 file starts, the first byte holds the profile
const KEYFRAME_420 = Buffer.from('82498342', 'hex');
const KEYFRAME_444 = Buffer.from('a2498342', 'hex');

describe('garage clips', () => {
  // chromium reuses the memory of 4:2:0 pictures before a busy graphics card has read
  // them, so the clips jump back and forth next to a running game
  test('should be stored with full color resolution', () => {
    const clips = readdirSync(FOLDER).filter((name) => name.endsWith('.webm'));

    expect(clips).toHaveLength(21);

    for (const name of clips) {
      const file = readFileSync(join(FOLDER, name));

      expect([name, file.includes(KEYFRAME_444)]).toEqual([name, true]);
      expect([name, file.includes(KEYFRAME_420)]).toEqual([name, false]);
    }
  });
});
