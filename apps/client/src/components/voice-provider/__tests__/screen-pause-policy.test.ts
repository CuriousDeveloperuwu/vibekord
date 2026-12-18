import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createScreenPauseChoices } from '../screen-pause-policy';

test('new streams respect the existing setting in both directions', () => {
  const policy = createScreenPauseChoices();
  assert.equal(policy.begin(1, true, false), true);
  assert.equal(policy.begin(2, false, false), false);
  assert.equal(policy.audioPaused(1, true), true);
  assert.equal(policy.audioPaused(2, true), false);
});

test('audio-first arrivals never play until an actual screen is available', () => {
  const policy = createScreenPauseChoices();
  assert.equal(policy.audioPaused(1, false), true);
  assert.equal(policy.begin(1, false, false), false);
  assert.equal(policy.audioPaused(1, false), true);
  assert.equal(policy.audioPaused(1, true), false);
});

test('a live manual pause survives consumer replacement and default changes', () => {
  const policy = createScreenPauseChoices();
  policy.begin(1, false, false);
  policy.set(1, true);
  assert.equal(policy.begin(1, false, true), true);
  assert.equal(policy.audioPaused(1, true), true);
  policy.set(1, false);
  assert.equal(policy.begin(1, true, true), false);
  assert.equal(policy.audioPaused(1, true), false);
  // A genuinely new share uses the current preference again.
  assert.equal(policy.begin(1, true, false), true);
  policy.clear();
  assert.equal(policy.audioPaused(1, true), true);
});
