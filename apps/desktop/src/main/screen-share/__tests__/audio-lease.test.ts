import { describe, expect, test } from 'bun:test';
import { createAudioLease } from '../audio-lease';

describe('PipeWire audio route lease', () => {
  test('another owner cannot unlink or replace an active route', () => {
    const lease = createAudioLease(() => undefined);
    let links = 0;
    let unlinks = 0;
    const link = () => {
      links++;
      return true;
    };
    const unlink = () => {
      unlinks++;
    };
    expect(lease.acquire('native:1', link, unlink)).toBe(true);
    expect(lease.acquire('server:2', link, unlink)).toBe(false);
    expect(lease.acquire('native:1', link, unlink)).toBe(false);
    expect(lease.release('server:2')).toBe(false);
    expect(links).toBe(1);
    expect(unlinks).toBe(0);
    expect(lease.release('native:1')).toBe(true);
    expect(lease.acquire('server:2', link, unlink)).toBe(true);
    expect(links).toBe(2);
    expect(unlinks).toBe(1);
  });

  test('a failed link cleans up before another owner may acquire', () => {
    const lease = createAudioLease(() => undefined);
    let cleaned = 0;
    expect(
      lease.acquire(
        'a',
        () => false,
        () => {
          cleaned++;
        }
      )
    ).toBe(false);
    expect(cleaned).toBe(1);
    expect(
      lease.acquire(
        'b',
        () => true,
        () => undefined
      )
    ).toBe(true);
  });

  test('a thrown link also attempts cleanup', () => {
    const lease = createAudioLease(() => undefined);
    let cleaned = 0;
    expect(
      lease.acquire(
        'a',
        () => {
          throw new Error('partial link');
        },
        () => {
          cleaned++;
        }
      )
    ).toBe(false);
    expect(cleaned).toBe(1);
    expect(
      lease.acquire(
        'b',
        () => true,
        () => undefined
      )
    ).toBe(true);
  });

  test('a failed unlink blocks replacement until cleanup succeeds', () => {
    let failures = 0;
    const lease = createAudioLease(() => {
      failures++;
    });
    let canUnlink = false;
    let nextLinks = 0;
    expect(
      lease.acquire(
        'a',
        () => true,
        () => {
          if (!canUnlink) throw new Error('PipeWire unavailable');
        }
      )
    ).toBe(true);
    expect(lease.release('a')).toBe(false);
    const nextLink = () => {
      nextLinks++;
      return true;
    };
    expect(lease.acquire('b', nextLink, () => undefined)).toBe(false);
    expect(failures).toBe(2);
    expect(nextLinks).toBe(0);
    canUnlink = true;
    expect(lease.acquire('b', nextLink, () => undefined)).toBe(true);
    expect(lease.release('a')).toBe(false);
    expect(nextLinks).toBe(1);
  });

  test('failed acquisition and failed cleanup also reserve the route', () => {
    const lease = createAudioLease(() => undefined);
    let canUnlink = false;
    const unlink = () => {
      if (!canUnlink) throw new Error('partial route');
    };
    expect(lease.acquire('a', () => false, unlink)).toBe(false);
    expect(
      lease.acquire(
        'b',
        () => true,
        () => undefined
      )
    ).toBe(false);
    canUnlink = true;
    expect(
      lease.acquire(
        'b',
        () => true,
        () => undefined
      )
    ).toBe(true);
  });
});
