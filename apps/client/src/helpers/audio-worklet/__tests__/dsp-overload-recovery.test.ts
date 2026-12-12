import { expect, test } from 'bun:test';
import { createDspOverloadRecovery } from '../dsp-overload-recovery';

test('backs off after sustained overload and stops retrying after two attempts', () => {
  const recovery = createDspOverloadRecovery();
  recovery.recordOverload(1000);
  expect(recovery.isOverloaded()).toBe(true);
  expect(recovery.retryWhenDue(30_999)).toBe(false);
  expect(recovery.retryWhenDue(31_000)).toBe(true);
  expect(recovery.retryWhenDue(31_000)).toBe(false);
  expect(recovery.isOverloaded()).toBe(false);

  recovery.recordOverload(35_000);
  expect(recovery.retryWhenDue(154_999)).toBe(false);
  expect(recovery.retryWhenDue(155_000)).toBe(true);
  recovery.recordOverload(159_000);
  expect(recovery.retryWhenDue(600_000)).toBe(false);
  expect(recovery.isOverloaded()).toBe(true);
});

test('changing the preferred engine clears the previous cooldown and retry budget', () => {
  const recovery = createDspOverloadRecovery();
  recovery.recordOverload(1000);
  recovery.reset();
  expect(recovery.isOverloaded()).toBe(false);
  expect(recovery.retryWhenDue(60_000)).toBe(false);
  recovery.recordOverload(60_000);
  expect(recovery.retryWhenDue(90_000)).toBe(true);
});
