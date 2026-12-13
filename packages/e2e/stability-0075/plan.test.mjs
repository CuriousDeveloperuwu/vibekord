import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlan, summarizeSoak, reconnectModes } from './plan.mjs';
const plan = parsePlan();
const complete = { status: 'pass', continuousSeconds: 3600, samples: 60, maxSampleGapSeconds: 61, completedCycles: 10, cleanup: true,
  reconnects: Array.from({ length: 10 }, (_, i) => ({ mode: reconnectModes[i % 4], pass: true, newSocket: true, offerVerified: true })) };
test('defaults are a full 60-minute call and ten reconnect cycles', () => {
  assert.deepEqual(plan, { minutes: 60, cycles: 10, sampleSeconds: 60 });
  assert.equal(summarizeSoak(plan, complete).fullDuration, true);
});
test('short smoke cannot claim full soak acceptance', () => {
  const short = parsePlan('1', '4', '15');
  const data = { ...complete, continuousSeconds: 60, samples: 4, maxSampleGapSeconds: 15, completedCycles: 4, reconnects: complete.reconnects.slice(0, 4) };
  assert.equal(summarizeSoak(short, data).passed, true);
  assert.equal(summarizeSoak(short, data).fullDuration, false);
});
test('reject invalid plans', () => {
  for (const args of [['0'], ['481'], ['NaN'], ['1.5'], ['60', '3'], ['60', '101'], ['60', '10', '4'], ['60', '10', '121']]) assert.throws(() => parsePlan(...args));
});
test('missing or failed samples, reconnects, and cleanup cannot pass', () => {
  for (const change of [{ samples: 59 }, { maxSampleGapSeconds: 91 }, { continuousSeconds: 3599 }, { completedCycles: 9 }, { cleanup: false }, { status: 'fail' }, { reconnects: complete.reconnects.slice(0, 9) }, { reconnects: complete.reconnects.map(row => ({ ...row, newSocket: false })) }, { reconnects: complete.reconnects.map(row => ({ ...row, offerVerified: false })) }, { reconnects: complete.reconnects.map(row => ({ ...row, mode: 'valid' })) }]) {
    assert.equal(summarizeSoak(plan, { ...complete, ...change }).passed, false);
  }
});
