import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createSourceLoss } from '../source-loss';

// deterministic monotonic test timeline, no capture hardware required.
const fakeTime = (run: (advance: (ms: number) => void) => void) => {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const realNow = Date.now;
  let now = 0;
  type Job = { at: number; task: () => void; unref: () => void };
  const jobs = new Set<Job>();
  globalThis.setTimeout = ((task: () => void, delay = 0) => {
    const job = { at: now + delay, task, unref: () => {} };
    jobs.add(job);
    return job;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((job: Job) =>
    jobs.delete(job)) as unknown as typeof clearTimeout;
  Date.now = () => now;
  try {
    run((ms) => {
      const target = now + ms;
      for (;;) {
        const job = [...jobs]
          .filter((job) => job.at <= target)
          .sort((a, b) => a.at - b.at)[0];
        if (!job) break;
        now = job.at;
        jobs.delete(job);
        job.task();
      }
      now = target;
    });
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
    Date.now = realNow;
  }
};

test('normal source loss expires once, repeated loss does not postpone it', () =>
  fakeTime((advance) => {
    let expired = 0;
    const loss = createSourceLoss(() => expired++);
    loss.lost(false);
    advance(9000);
    loss.lost(false);
    assert.equal(loss.get()?.deadline, 10000);
    advance(1000);
    assert.equal(expired, 1);
    assert.equal(loss.get(), null);
    advance(30000);
    assert.equal(expired, 1);
  }));

test('League client gets a distinct 10s phase before the stop countdown', () =>
  fakeTime((advance) => {
    let expired = 0;
    const loss = createSourceLoss(() => expired++);
    loss.lost(true);
    assert.equal(loss.get()?.leagueWaiting, true);
    assert.equal(loss.wait(), false);
    advance(10000);
    assert.equal(loss.get()?.leagueWaiting, false);
    assert.equal(loss.get()?.deadline, 20000);
    advance(10000);
    assert.equal(expired, 1);
  }));

test('Wait extends the countdown, clearing on recovery prevents stale expiry', () =>
  fakeTime((advance) => {
    let expired = 0;
    const loss = createSourceLoss(() => expired++);
    loss.lost(false, true);
    advance(9000);
    assert.equal(loss.wait(), true);
    assert.equal(loss.get()?.requiresReselect, true);
    assert.equal(loss.get()?.deadline, 19000);
    advance(9999);
    loss.clear();
    advance(30000);
    assert.equal(expired, 0);
    assert.equal(loss.get(), null);
  }));

test('portal closure during source loss requires reselection without resetting the deadline', () =>
  fakeTime((advance) => {
    let expired = 0;
    const loss = createSourceLoss(() => expired++);
    loss.lost(false);
    advance(9000);
    loss.lost(false, true);
    assert.deepEqual(loss.get(), {
      deadline: 10000,
      leagueWaiting: false,
      requiresReselect: true
    });
    advance(1000);
    assert.equal(expired, 1);
  }));
