import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createStatsPollGate } from '../stats-poll-gate';

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

test('admits one poll until its completion', () => {
  const gate = createStatsPollGate();
  const first = gate.begin()!;
  assert.equal(first.isCurrent(), true);
  assert.equal(gate.begin(), undefined);
  first.finish();
  assert.equal(first.isCurrent(), false);
  assert.ok(gate.begin());
});

test('invalidates an old report without releasing the replacement', () => {
  const gate = createStatsPollGate();
  const old = gate.begin()!;
  gate.invalidate();
  const current = gate.begin()!;
  assert.equal(old.isCurrent(), false);
  old.finish();
  assert.equal(current.isCurrent(), true);
  assert.equal(gate.begin(), undefined);
  current.finish();
  assert.ok(gate.begin());
});

test('repeated invalidation and late completion cannot release a newer poll', () => {
  const gate = createStatsPollGate();
  const first = gate.begin()!;
  gate.invalidate();
  const second = gate.begin()!;
  gate.invalidate();
  const third = gate.begin()!;
  first.finish();
  second.finish();
  assert.equal(third.isCurrent(), true);
  assert.equal(gate.begin(), undefined);
});

test('a burst of 100 timer ticks starts only one unresolved collection', async () => {
  const gate = createStatsPollGate();
  const work = deferred();
  let calls = 0;
  let reports = 0;
  const tick = async () => {
    const poll = gate.begin();
    if (!poll) return;
    try {
      calls++;
      await work.promise;
      if (poll.isCurrent()) reports++;
    } finally {
      poll.finish();
    }
  };
  const burst = Array.from({ length: 100 }, tick);
  assert.equal(calls, 1);
  work.resolve();
  await Promise.all(burst);
  assert.equal(reports, 1);
  await tick();
  assert.equal(calls, 2);
});

test('retired asynchronous reports cannot publish to a replacement session', async () => {
  const gate = createStatsPollGate();
  const work = deferred();
  let published = false;
  const old = gate.begin()!;
  const pending = work.promise.then(() => {
    try {
      if (old.isCurrent()) published = true;
    } finally {
      old.finish();
    }
  });
  gate.invalidate();
  const replacement = gate.begin()!;
  work.resolve();
  await pending;
  assert.equal(published, false);
  assert.equal(replacement.isCurrent(), true);
});

test('finally releases the gate after a rejected collection', async () => {
  const gate = createStatsPollGate();
  const collect = async () => {
    const poll = gate.begin()!;
    try {
      await Promise.reject(new Error('getStats failed'));
    } finally {
      poll.finish();
    }
  };
  await assert.rejects(collect(), /getStats failed/);
  assert.ok(gate.begin());
});
