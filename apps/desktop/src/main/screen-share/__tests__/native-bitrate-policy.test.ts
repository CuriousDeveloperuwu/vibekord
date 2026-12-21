import { expect, test } from 'bun:test';
import {
  createNativeBitratePolicy,
  nativeBitrateCeiling,
  nativeStartingBitrate,
  parseNativeFeedback
} from '../native-bitrate-policy';

const sample = (
  at: number,
  nackRatio: number,
  ingressKbps = 6000,
  packets = 500,
  probeMs = 20
) => ({
  v: 1,
  at,
  packets,
  nackRatio,
  ingressKbps,
  probeMs,
  idleProbeMs: 20
});

test('conservative startup respects configured ceiling and quickly ramps up', () => {
  const policy = createNativeBitratePolicy(10000);
  expect(policy.bitrate).toBe(6000);
  expect(nativeStartingBitrate(500)).toBe(500);
  expect(nativeBitrateCeiling(100000)).toBe(65535);
  for (let i = 1; i <= 8; i++)
    policy.observe(sample(i * 1000, 0, policy.bitrate));
  expect(policy.bitrate).toBe(10000);
});

test('severe loss reduces bitrate promptly and recovers after fresh healthy evidence', () => {
  const policy = createNativeBitratePolicy(10000);
  expect(policy.observe(sample(1000, 0.05))).toBe(3300);
  expect(policy.observe(sample(1000, 0.1))).toBeUndefined();
  expect(policy.observe(sample(2000, 0, 3300))).toBeUndefined();
  for (let i = 3; i <= 15; i++)
    policy.observe(sample(i * 1000, 0, policy.bitrate));
  expect(policy.bitrate).toBe(10000);
});

test('low queue growth triggers pre-loss reduction', () => {
  const policy = createNativeBitratePolicy(8000);
  for (let i = 1; i <= 3; i++)
    policy.observe(sample(i * 1000, 0, policy.bitrate));
  const before = policy.bitrate;
  expect(policy.observe(sample(4000, 0, before, 500, 42))).toBeUndefined();
  expect(policy.observe(sample(5000, 0, before, 500, 43))).toBe(
    Math.floor(before * 0.78)
  );
});

test('strong delay causes immediate reduction without packet loss', () => {
  const policy = createNativeBitratePolicy(10000);
  expect(policy.observe(sample(1000, 0, 6000, 500, 120))).toBe(3300);
});

test('low traffic, missing data and duplicate samples cannot ramp rate', () => {
  const policy = createNativeBitratePolicy(30000);
  for (let i = 1; i < 20; i++)
    expect(policy.observe(sample(i * 1000, 0, 10, 5))).toBeUndefined();
  expect(policy.observe(sample(5000, 0.5))).toBeUndefined();
  for (let i = 20; i < 40; i++) policy.observe(sample(i * 1000, 1));
  expect(policy.bitrate).toBe(500);
  expect(
    parseNativeFeedback({ ...sample(1, 0), ingressKbps: Infinity })
  ).toBeUndefined();
});

test('learns delay while switching and only changes when encoder is available', () => {
  const policy = createNativeBitratePolicy(10000);
  for (let at = 1000; at <= 3000; at += 1000)
    expect(policy.observe(sample(at, 0, 5000, 500, 45), false)).toBeUndefined();
  expect(policy.bitrate).toBe(6000);
  expect(policy.observe(sample(4000, 0, 5500, 500, 46))).toBe(4680);
});

test('missing ack reconciles to the last confirmed bitrate and permits another attempt', () => {
  const policy = createNativeBitratePolicy(10000);
  expect(policy.observe(sample(1000, 0.05))).toBe(3300);
  policy.reconcile(6000);
  expect(policy.bitrate).toBe(6000);
  expect(policy.observe(sample(5000, 0.05))).toBe(3300);
});

test('distant but stable connection is not mistaken for uplink congestion', () => {
  const policy = createNativeBitratePolicy(10000);
  for (let i = 1; i <= 10; i++)
    policy.observe({
      ...sample(i * 1000, 0, policy.bitrate, 500, 210),
      idleProbeMs: 200
    });
  expect(policy.bitrate).toBe(10000);
});
