import type { TLeagueCaptureTarget } from '@sharkord/shared';
import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  LEAGUE_SHARE_GRACE_MS,
  maintainScreenShare,
  SCREEN_SHARE_GRACE_MS
} from '../screen-share-recovery';

class Track extends EventTarget {
  enabled = true;
  muted = false;
  mute(value: boolean) {
    this.muted = value;
    this.dispatchEvent(new Event(value ? 'mute' : 'unmute'));
  }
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

// Keep tests deterministic without needing browser capture hardware or real delays.
const fakeTime = async (
  run: (
    advance: (ms: number) => Promise<void>,
    flush: () => Promise<void>
  ) => Promise<void>
) => {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const realNow = Date.now;
  let now = 0;
  let id = 0;
  const jobs = new Map<number, { at: number; task: () => void }>();
  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  globalThis.setTimeout = ((task: () => void, delay = 0) => {
    jobs.set(++id, { at: now + delay, task });
    return id;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((id: number) => {
    jobs.delete(id);
  }) as unknown as typeof clearTimeout;
  Date.now = () => now;
  try {
    await run(async (ms) => {
      const until = now + ms;
      for (;;) {
        const next = [...jobs.entries()]
          .filter(([, job]) => job.at <= until)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        now = next[1].at;
        jobs.delete(next[0]);
        next[1].task();
        await flush();
      }
      now = until;
      await flush();
    }, flush);
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
    Date.now = realNow;
  }
};

const source = (
  id: string | null,
  ids = id ? [id] : []
): TLeagueCaptureTarget => ({
  captureId: 1,
  initialSourceId: 'client',
  sourceId: id,
  sourceIds: ids,
  verified: true
});

const setup = (target?: () => Promise<TLeagueCaptureTarget | null>) => {
  const track = new Track();
  const audio = new Track();
  const replacements: Track[] = [];
  let expired = 0;
  const stop = maintainScreenShare({
    track: track.asTrack(),
    audioTracks: [audio.asTrack()],
    getTarget: target,
    capture: async () => new Track().asTrack(),
    replace: async (next) => {
      replacements.push(next as unknown as Track);
    },
    onTrackChanged: () => {},
    onExpired: () => {
      expired++;
    },
    onError: (error) => {
      throw error;
    }
  });
  return { track, audio, replacements, stop, expired: () => expired };
};

test('normal source loss has a ten-second grace and mutes audio immediately', async () =>
  fakeTime(async (advance) => {
    const state = setup();
    state.track.end();
    assert.equal(state.audio.enabled, false);
    await advance(SCREEN_SHARE_GRACE_MS - 1);
    assert.equal(state.expired(), 0);
    await advance(1);
    assert.equal(state.expired(), 1);
  }));

test('game and lobby replace tracks without ending producer', async () =>
  fakeTime(async (advance, flush) => {
    let target = source('client');
    const state = setup(async () => target);
    await flush();
    target = source('game', ['client', 'game']);
    await advance(1500);
    assert.equal(state.replacements.length, 1);
    assert.equal(state.track.readyState, 'ended');
    target = source('client');
    await advance(1500);
    assert.equal(state.replacements.length, 2);
    assert.equal(state.expired(), 0);
    state.stop();
  }));

test('League waits longer and restores audio when the new window is ready', async () =>
  fakeTime(async (advance, flush) => {
    let target = source('client');
    const state = setup(async () => target);
    await flush();
    target = source(null);
    state.track.end();
    await advance(6000);
    assert.equal(state.expired(), 0);
    assert.equal(state.audio.enabled, false);
    target = source('game');
    await advance(1500);
    assert.equal(state.replacements.length, 1);
    assert.equal(state.audio.enabled, true);
    await advance(LEAGUE_SHARE_GRACE_MS);
    assert.equal(state.expired(), 0);
    state.stop();
  }));

test('League times out when neither window returns', async () =>
  fakeTime(async (advance, flush) => {
    let target = source('client');
    const state = setup(async () => target);
    await flush();
    target = source(null);
    state.track.end();
    await advance(LEAGUE_SHARE_GRACE_MS);
    assert.equal(state.expired(), 1);
    assert.equal(state.replacements.length, 0);
  }));

test('native stop on an existing source does not recapture', async () =>
  fakeTime(async (advance, flush) => {
    const state = setup(async () => source('client'));
    await flush();
    state.track.end();
    await advance(LEAGUE_SHARE_GRACE_MS);
    assert.equal(state.replacements.length, 0);
    assert.equal(state.expired(), 1);
  }));

test('manual stop cancels pending capture and prevents replacement', async () =>
  fakeTime(async (advance, flush) => {
    const track = new Track();
    const next = new Track();
    let target = source('client');
    let resolve!: (track: MediaStreamTrack) => void;
    let replacements = 0;
    let expired = 0;
    const stop = maintainScreenShare({
      track: track.asTrack(),
      audioTracks: [],
      getTarget: async () => target,
      capture: () =>
        new Promise((done) => {
          resolve = done;
        }),
      replace: async () => {
        replacements++;
      },
      onTrackChanged: () => {},
      onExpired: () => {
        expired++;
      },
      onError: (error) => {
        throw error;
      }
    });
    await flush();
    target = source('game');
    await advance(1500);
    stop();
    resolve(next.asTrack());
    await flush();
    await advance(LEAGUE_SHARE_GRACE_MS);
    assert.equal(next.readyState, 'ended');
    assert.equal(replacements, 0);
    assert.equal(expired, 0);
  }));

test('no recapture without opt-in or with a failed identity check', async () =>
  fakeTime(async (advance, flush) => {
    const ordinary = setup(async () => null);
    await flush();
    const unknown = setup(async () => ({ ...source('game'), verified: false }));
    await advance(5000);
    assert.equal(ordinary.replacements.length, 0);
    assert.equal(unknown.replacements.length, 0);
    ordinary.stop();
    unknown.stop();
  }));

test('manual source selection can suspend and resume League polling without ending the active track', async () =>
  fakeTime(async (advance, flush) => {
    let calls = 0;
    let selected = 'client';
    const state = setup(async () => {
      calls++;
      return source(selected, ['client', 'game']);
    });
    await flush();
    const resume = await state.stop.suspend();
    const before = calls;
    selected = 'game';
    await advance(3000);
    assert.equal(calls, before);
    assert.equal(state.track.readyState, 'live');
    assert.equal(state.replacements.length, 0);
    resume();
    await advance(1500);
    assert.equal(state.replacements.length, 1);
    state.stop();
  }));

test('manual suspension waits for an in-flight League lookup and prevents its replacement', async () =>
  fakeTime(async (_advance, flush) => {
    let finish!: (target: TLeagueCaptureTarget) => void;
    const pending = new Promise<TLeagueCaptureTarget>((resolve) => {
      finish = resolve;
    });
    const state = setup(() => pending);
    const suspension = state.stop.suspend();
    finish(source('game', ['client', 'game']));
    await suspension;
    await flush();
    assert.equal(state.replacements.length, 0);
    assert.equal(state.track.readyState, 'live');
    state.stop();
  }));

test('temporary mute recovers without replacing the track', async () =>
  fakeTime(async (advance) => {
    const state = setup();
    state.track.mute(true);
    assert.equal(state.audio.enabled, false);
    await advance(9000);
    state.track.mute(false);
    assert.equal(state.audio.enabled, true);
    await advance(20000);
    assert.equal(state.expired(), 0);
    state.stop();
  }));

test('wait extends a normal countdown; stop now expires immediately', async () =>
  fakeTime(async (advance) => {
    const state = setup();
    state.track.end();
    await advance(9000);
    state.stop.wait();
    await advance(9999);
    assert.equal(state.expired(), 0);
    state.stop.stopNow();
    assert.equal(state.expired(), 1);
    await advance(20000);
    assert.equal(state.expired(), 1);
  }));

test('loss of League client does not get the game-only extra grace', async () =>
  fakeTime(async (advance, flush) => {
    let target: TLeagueCaptureTarget = {
      ...source('client'),
      previousRole: 'client'
    };
    const state = setup(async () => target);
    await flush();
    target = { ...source(null), previousRole: 'client' };
    state.track.end();
    await advance(9999);
    assert.equal(state.expired(), 0);
    await advance(1);
    assert.equal(state.expired(), 1);
  }));
