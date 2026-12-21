import { expect, test } from 'bun:test';
import {
  createNativeBitratePolicy,
  nativeBitrateCeiling,
  parseNativeFeedback
} from '../native-bitrate-policy';

const sample = (
  at: number,
  nackRatio: number,
  ingressKbps = 2500,
  packets = 500,
  probeMs = 20
) => ({
  v: 1,
  at,
  packets,
  nackRatio,
  ingressKbps,
  probeMs
});

test('starts at the configured bitrate, within the encoder limit', () => {
  const policy = createNativeBitratePolicy(10000);
  expect(policy.bitrate).toBe(10000);
  expect(nativeBitrateCeiling(100000)).toBe(65535);
  expect(nativeBitrateCeiling(500)).toBe(500);
  for (let i = 1; i <= 6; i++)
    expect(policy.observe(sample(i * 1000, 0, 10000))).toBeUndefined();
  expect(policy.reason).toBe('startup');
});

test('drops promptly on loss and ramps back after fresh healthy traffic', () => {
  const policy = createNativeBitratePolicy(10000);
  expect(policy.observe(sample(1000, 0.05, 10000))).toBe(5000);
  expect(policy.observe(sample(1000, 0.1))).toBeUndefined();
  for (let i = 2; i < 20; i++)
    expect(policy.observe(sample(i * 1000, 0, 5000))).toBeUndefined();
  expect(policy.observe(sample(20000, 0, 5000))).toBe(5500);
});
test('pre-loss queue pressure reduces bitrate on two elevated latency samples', () => {
  const policy = createNativeBitratePolicy(8000);
  for (let i = 1; i <= 3; i++) policy.observe(sample(i * 1000, 0));
  expect(policy.observe(sample(4000, 0, 2500, 500, 90))).toBeUndefined();
  expect(policy.observe(sample(5000, 0, 2500, 500, 95))).toBe(5600);
});
test('low traffic, missing samples and ancient samples cannot increase the rate', () => {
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

test('uses the idle reference to detect startup congestion while preserving the configured start', () => {
  const policy = createNativeBitratePolicy(10000);
  expect(policy.bitrate).toBe(10000);
  expect(
    policy.observe({ ...sample(1000, 0, 8000, 500, 140), idleProbeMs: 30 })
  ).toBeUndefined();
  expect(
    policy.observe({ ...sample(2000, 0, 8000, 500, 140), idleProbeMs: 30 })
  ).toBe(7000);
  const remote = createNativeBitratePolicy(10000);
  for (let at = 1000; at <= 5000; at += 1000)
    expect(
      remote.observe({ ...sample(at, 0, 10000, 500, 210), idleProbeMs: 200 })
    ).toBeUndefined();
  expect(remote.bitrate).toBe(10000);
});

test('learns delay during a switch without changing the encoder until it is available', () => {
  const policy = createNativeBitratePolicy(10000);
  for (let at = 1000; at <= 3000; at += 1000)
    expect(policy.observe(sample(at, 0), false)).toBeUndefined();
  expect(
    policy.observe(sample(4000, 0, 8500, 500, 140), false)
  ).toBeUndefined();
  expect(policy.bitrate).toBe(10000);
  expect(policy.observe(sample(5000, 0, 8500, 500, 140))).toBe(7000);
});
