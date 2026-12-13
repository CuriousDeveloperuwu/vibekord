import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RATE, BLOCK, addNoise, compare, loadProcessor, makeFixture, measureDelay, render } from './dsp-audit.mjs';

const block = (value) => new Float32Array(BLOCK).fill(value);

test('seeded fixtures are repeatable and noisy variants differ', () => {
  const a = makeFixture(), b = makeFixture();
  assert.deepEqual(a, b);
  assert.equal(a.length % BLOCK, 0);
  assert.deepEqual(addNoise(a, .01), addNoise(b, .01));
  assert.notDeepEqual(a, addNoise(a, .01));
});
test('bypass preserves samples exactly and exact-match dB is null', () => {
  const clean = makeFixture();
  const { output } = render(clean, 'bypass');
  assert.deepEqual(output, clean);
  const result = compare(clean, clean, output, 0);
  assert.equal(result.referenceMatch, true);
  assert.equal(result.outputReferenceSnrDb, null);
  assert.equal(result.clippedSamples, 0);
});
test('chirp measures zero bypass and 15 ms gate delay', () => {
  assert.equal(measureDelay('bypass').frames, 0);
  assert.equal(measureDelay('gate').frames, 720);
  assert.equal(measureDelay('combined').frames, 720);
});
test('delay compensation restores exact-match score', () => {
  const clean = makeFixture();
  const delayed = new Float32Array(clean.length);
  delayed.set(clean.subarray(0, clean.length - 720), 720);
  assert.equal(compare(clean, clean, delayed, 720).referenceMatch, true);
  assert.equal(compare(clean, clean, delayed, 0).referenceMatch, false);
});
test('gate removes quiet pause noise without creating non-finite samples', () => {
  const clean = makeFixture();
  const input = addNoise(clean, .002);
  const { output } = render(input, 'gate');
  const result = compare(clean, input, output, 720);
  assert.ok(result.inputPauseRms > 0);
  assert.ok(result.outputPauseRms < result.inputPauseRms / 10);
  assert.ok(Number.isFinite(result.outputReferenceSnrDb));
});
test('gate missing-input flush and disable/enable do not replay old speech', () => {
  const { instance: gate } = loadProcessor('noise-gate');
  for (let i = 0; i < 10; i++) gate.process([[block(.2)]], [[block(0)]]);
  const missing = block(1);
  gate.process([[]], [[missing]]);
  assert.ok(missing.every(x => x === 0));
  const next = block(1);
  gate.process([[block(0)]], [[next]]);
  assert.ok(next.every(x => x === 0));
  gate.port.onmessage({ data: { type: 'config', enabled: false } });
  gate.process([[block(.1)]], [[next]]);
  assert.deepEqual(next, block(.1));
  gate.port.onmessage({ data: { type: 'config', enabled: true } });
  for (let i = 0; i < 10; i++) {
    const out = block(0); gate.process([[block(0)]], [[out]]);
    assert.ok(out.every(x => x === 0));
  }
});
test('invalid gate config is ignored; diagnostic clipping never leaks raw input', () => {
  const { instance: gate } = loadProcessor('noise-gate');
  gate.port.onmessage({ data: { type: 'config', thresholdDb: NaN, holdMs: Infinity, enabled: 'bad' } });
  assert.equal(gate.thresholdDb, -48);
  assert.equal(gate.holdMs, 220);
  assert.equal(gate.enabled, true);
  const { instance: gain, events } = loadProcessor('microphone-gain');
  const out = block(1);
  gain.process([[], [block(1)]], [[out]], { enabled: [1] });
  assert.ok(out.every(x => x === 0));
  assert.equal(events[0].clipping, true);
  for (let i = 0; i < Math.ceil(.76 * RATE / BLOCK); i++) gain.process([[], []], [[out]], { enabled: [1] });
  assert.equal(events.at(-1).clipping, false);
});
test('invalid fixtures, alignment, render mode and non-finite output are rejected', () => {
  assert.throws(() => makeFixture(new Float32Array([NaN])));
  assert.throws(() => makeFixture(new Float32Array([0])));
  assert.throws(() => render(block(0), 'unknown'));
  assert.throws(() => compare(block(0), block(0), block(0), -1));
  assert.throws(() => compare(block(0), block(0), block(NaN), 0));
});
