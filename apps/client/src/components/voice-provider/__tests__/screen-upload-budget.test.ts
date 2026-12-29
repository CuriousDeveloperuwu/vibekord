import { expect, test } from 'bun:test';
import { createScreenUploadBudget } from '../screen-upload-budget';

const sample = (at: number, rttMs: number, availableBps = 8_000_000) => ({
  id: 'ice-pair',
  at,
  rttMs,
  availableBps
});

test('queue growth lowers the screen cap before loss and preserves room for voice', () => {
  const policy = createScreenUploadBudget(8_000_000);
  for (let i = 1; i <= 3; i++)
    expect(policy.observe(sample(i * 3000, 20))).toBeUndefined();
  expect(policy.observe(sample(12000, 45, 4_000_000))).toBeUndefined();
  expect(policy.observe(sample(15000, 46, 4_000_000))).toBe(3_072_000);
  for (let i = 6; i <= 15; i++) policy.observe(sample(i * 3000, 20));
  expect(policy.cap).toBe(8_000_000);
});

test('stable high RTT and small bandwidth estimate alone do not shrink a static stream', () => {
  const policy = createScreenUploadBudget(8_000_000);
  for (let i = 1; i <= 7; i++)
    expect(policy.observe(sample(i * 3000, 200, 500_000))).toBeUndefined();
  expect(policy.cap).toBe(8_000_000);
});

test('a route that got slower releases the cap instead of holding it down', () => {
  const policy = createScreenUploadBudget(8_000_000);

  for (let i = 1; i <= 3; i++) policy.observe(sample(i * 3000, 20));
  for (let i = 4; i <= 6; i++) policy.observe(sample(i * 3000, 170));
  expect(policy.cap).toBeLessThan(2_000_000);

  for (let i = 7; i <= 20; i++) policy.observe(sample(i * 3000, 170));
  expect(policy.cap).toBeGreaterThan(5_000_000);
});

test('invalid and stale stats cannot increase or decrease the cap', () => {
  const policy = createScreenUploadBudget(8_000_000);
  for (let i = 1; i <= 3; i++) policy.observe(sample(i * 3000, 20));
  expect(policy.observe(sample(9000, 200))).toBeUndefined();
  expect(policy.observe(undefined)).toBeUndefined();
  expect(policy.cap).toBe(8_000_000);
});
