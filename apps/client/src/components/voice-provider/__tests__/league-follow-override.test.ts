import type { TLeagueCaptureTarget } from '@sharkord/shared';
import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  maintainScreenShare,
  SCREEN_SHARE_GRACE_MS
} from '../screen-share-recovery';

class Track extends EventTarget {
  enabled = true;
  readyState: MediaStreamTrackState = 'live';
  stop() {
    this.readyState = 'ended';
  }
  end() {
    this.stop();
    this.dispatchEvent(new Event('ended'));
  }
  asTrack() {
    return this as unknown as MediaStreamTrack;
  }
}
const target = (
  id: string | null,
  ids = id ? [id] : []
): TLeagueCaptureTarget => ({
  captureId: 1,
  initialSourceId: 'client',
  sourceId: id,
  sourceIds: ids,
  verified: true
});
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const withClock = async (
  run: (
    advance: (ms: number) => Promise<void>,
    flush: () => Promise<void>
  ) => Promise<void>
) => {
  const saved = [
    globalThis.setTimeout,
    globalThis.clearTimeout,
    Date.now
  ] as const;
  let time = 0;
  let id = 0;
  const jobs = new Map<number, { at: number; fn: () => void }>();
  const flush = async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve();
  };
  globalThis.setTimeout = ((fn: () => void, ms = 0) => {
    jobs.set(++id, { at: time + ms, fn });
    return id;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((key: number) =>
    jobs.delete(key)) as unknown as typeof clearTimeout;
  Date.now = () => time;
  try {
    await run(async (ms) => {
      const end = time + ms;
      for (;;) {
        const next = [...jobs.entries()]
          .filter(([, j]) => j.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        time = next[1].at;
        jobs.delete(next[0]);
        next[1].fn();
        await flush();
      }
      time = end;
      await flush();
    }, flush);
  } finally {
    [globalThis.setTimeout, globalThis.clearTimeout, Date.now] = saved;
  }
};
const setup = (
  overrides: Partial<Parameters<typeof maintainScreenShare>[0]> = {}
) => {
  const video = new Track();
  const audio = new Track();
  const next = new Track();
  let current: TLeagueCaptureTarget | null = target('client');
  let captured = 0;
  let replaced = 0;
  let expired = 0;
  const states: boolean[] = [];
  const handle = maintainScreenShare({
    track: video.asTrack(),
    audioTracks: [audio.asTrack()],
    getTarget: async () => current,
    capture: async () => {
      captured++;
      return next.asTrack();
    },
    replace: async () => {
      replaced++;
    },
    onTrackChanged: () => {},
    onExpired: () => {
      expired++;
    },
    onFollowChanged: (active) => states.push(active),
    onError: (error) => {
      throw error;
    },
    ...overrides
  });
  return {
    video,
    audio,
    next,
    handle,
    states,
    set: (value: TLeagueCaptureTarget | null) => {
      current = value;
    },
    captured: () => captured,
    replaced: () => replaced,
    expired: () => expired
  };
};

test('manual override keeps the current track and normal source-loss cleanup', async () =>
  withClock(async (advance, flush) => {
    const s = setup();
    await flush();
    assert.deepEqual(s.states, [true]);
    s.handle.disableFollow();
    s.set(target('game', ['client', 'game']));
    await advance(20000);
    assert.equal(s.captured(), 0);
    assert.equal(s.video.readyState, 'live');
    assert.equal(s.audio.enabled, true);
    assert.deepEqual(s.states, [true, false]);
    s.video.end();
    await advance(SCREEN_SHARE_GRACE_MS);
    assert.equal(s.expired(), 1);
  }));

test('manual override during capture closes the uncommitted track', async () =>
  withClock(async (advance, flush) => {
    const pending = deferred<MediaStreamTrack>();
    const s = setup({ capture: () => pending.promise });
    await flush();
    s.set(target('game', ['client', 'game']));
    await advance(1500);
    s.handle.disableFollow();
    pending.resolve(s.next.asTrack());
    await flush();
    assert.equal(s.next.readyState, 'ended');
    assert.equal(s.replaced(), 0);
    assert.equal(s.video.readyState, 'live');
    s.handle();
  }));

test('manual override during a committed replacement keeps its new track', async () =>
  withClock(async (advance, flush) => {
    const pending = deferred<void>();
    let calls = 0;
    const s = setup({
      replace: () => {
        calls++;
        return pending.promise;
      }
    });
    await flush();
    s.set(target('game', ['client', 'game']));
    await advance(1500);
    assert.equal(calls, 1);
    s.handle.disableFollow();
    pending.resolve();
    await flush();
    assert.equal(s.video.readyState, 'ended');
    assert.equal(s.next.readyState, 'live');
    assert.deepEqual(s.states, [true, false]);
    s.handle();
  }));

test('never opens a target omitted from verified IDs', async () =>
  withClock(async (advance, flush) => {
    const s = setup();
    await flush();
    s.set(target('game', ['client']));
    await advance(1500);
    assert.equal(s.captured(), 0);
    assert.equal(s.video.enabled, true);
    s.handle();
  }));

test('verified disappearance suppresses live video and audio, then restores same source', async () =>
  withClock(async (advance, flush) => {
    const s = setup();
    await flush();
    s.set(target(null));
    await advance(1500);
    assert.equal(s.video.enabled, false);
    assert.equal(s.audio.enabled, false);
    s.set(target('client'));
    await advance(1500);
    assert.equal(s.video.enabled, true);
    assert.equal(s.audio.enabled, true);
    assert.equal(s.replaced(), 0);
    s.handle();
  }));

test('revoked or changed lease stops follow without recapturing', async () =>
  withClock(async (advance, flush) => {
    const s = setup();
    await flush();
    s.set({ ...target('game'), captureId: 2 });
    await advance(1500);
    assert.equal(s.captured(), 0);
    assert.deepEqual(s.states, [true, false]);
    assert.equal(s.video.readyState, 'live');
    s.handle();
  }));

test('initial identity failure does not announce an authorized follow', async () =>
  withClock(async (advance, flush) => {
    const s = setup({
      getTarget: async () => ({ ...target('game'), verified: false })
    });
    await flush();
    await advance(3000);
    assert.deepEqual(s.states, []);
    assert.equal(s.captured(), 0);
    s.handle();
  }));

test('OS stop while capture is pending never silently resumes an existing window', async () =>
  withClock(async (advance, flush) => {
    const pending = deferred<MediaStreamTrack>();
    const s = setup({ capture: () => pending.promise });
    await flush();
    s.set(target('game', ['client', 'game']));
    await advance(1500);
    s.video.end();
    pending.resolve(s.next.asTrack());
    await flush();
    assert.equal(s.replaced(), 0);
    assert.equal(s.next.readyState, 'ended');
    assert.deepEqual(s.states, [true, false]);
    s.handle();
  }));
