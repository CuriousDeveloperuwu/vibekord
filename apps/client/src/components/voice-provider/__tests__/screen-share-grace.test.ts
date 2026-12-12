import { describe, expect, test } from 'bun:test';
import {
  getScreenShareGraceSeconds,
  markNewScreenShare
} from '../screen-share-grace';

describe('screen share grace period', () => {
  test('counts down to zero after exactly five seconds', () => {
    const stream = {} as MediaStream;
    markNewScreenShare(stream, 1000);

    expect(getScreenShareGraceSeconds(stream, 1000)).toBe(5);
    expect(getScreenShareGraceSeconds(stream, 2000)).toBe(4);
    expect(getScreenShareGraceSeconds(stream, 5999)).toBe(1);
    expect(getScreenShareGraceSeconds(stream, 6000)).toBe(0);
    expect(getScreenShareGraceSeconds(stream, 9000)).toBe(0);
  });

  test('does not renew the grace period for the same receive stream', () => {
    const stream = {} as MediaStream;
    markNewScreenShare(stream, 0);
    markNewScreenShare(stream, 4000);
    expect(getScreenShareGraceSeconds(stream, 5000)).toBe(0);
  });

  test('a restarted share has its own independent deadline', () => {
    const old = {} as MediaStream;
    const fresh = {} as MediaStream;
    markNewScreenShare(old, 0);
    markNewScreenShare(fresh, 6000);
    expect(getScreenShareGraceSeconds(old, 6000)).toBe(0);
    expect(getScreenShareGraceSeconds(fresh, 6000)).toBe(5);
    expect(getScreenShareGraceSeconds(undefined, 6000)).toBe(0);
  });
});
