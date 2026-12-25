import { describe, expect, test } from 'bun:test';
import {
  createRetryGate,
  createTransportWatch,
  DISCONNECTED_GRACE_MS,
  isTransportHealthy,
  withTimeout
} from '../media-recovery';

describe('retry gate', () => {
  test('starts at once, spaces later attempts and never gives up', () => {
    let time = 0;
    const gate = createRetryGate([0, 2000, 5000], () => time);

    expect(gate.take()).toBe(true);
    time = 1999;
    expect(gate.take()).toBe(false);
    time = 2000;
    expect(gate.take()).toBe(true);
    time = 6999;
    expect(gate.take()).toBe(false);
    time = 7000;
    expect(gate.take()).toBe(true);
    time = 12_000;
    expect(gate.take()).toBe(true);
  });

  test('is due immediately after a reset', () => {
    const gate = createRetryGate([0, 2000], () => 0);

    gate.take();
    expect(gate.take()).toBe(false);
    gate.reset();
    expect(gate.take()).toBe(true);
  });
});

describe('transport watch', () => {
  test('rebuilds a missing, closed or failed transport', () => {
    const watch = createTransportWatch(() => 0);

    expect(watch.needsRebuild(undefined)).toBe(true);
    expect(
      watch.needsRebuild({ closed: true, connectionState: 'connected' })
    ).toBe(true);
    expect(
      watch.needsRebuild({ closed: false, connectionState: 'failed' })
    ).toBe(true);
    expect(watch.needsRebuild({ closed: false, connectionState: 'new' })).toBe(
      false
    );
  });

  test('gives a disconnected transport time to return', () => {
    let time = 0;
    const watch = createTransportWatch(() => time);
    const transport = { closed: false, connectionState: 'disconnected' };

    expect(watch.needsRebuild(transport)).toBe(false);
    time = DISCONNECTED_GRACE_MS - 1;
    expect(watch.needsRebuild(transport)).toBe(false);

    transport.connectionState = 'connected';
    expect(watch.needsRebuild(transport)).toBe(false);

    transport.connectionState = 'disconnected';
    expect(watch.needsRebuild(transport)).toBe(false);
    time += DISCONNECTED_GRACE_MS;
    expect(watch.needsRebuild(transport)).toBe(true);
    // a replacement starts with its own grace period
    expect(watch.needsRebuild({ ...transport })).toBe(false);
  });
});

test('only reports a usable transport as healthy', () => {
  const states = ['new', 'connected', 'connecting', 'disconnected', 'failed'];

  expect(
    states.filter((connectionState) =>
      isTransportHealthy({ closed: false, connectionState })
    )
  ).toEqual(['new', 'connected']);
  expect(
    isTransportHealthy({ closed: true, connectionState: 'connected' })
  ).toBe(false);
  expect(isTransportHealthy(undefined)).toBe(false);
});

test('a request without an answer does not block recovery', async () => {
  await expect(withTimeout(Promise.resolve('ok'), 1000)).resolves.toBe('ok');
  await expect(withTimeout(new Promise(() => {}), 5)).rejects.toThrow(
    'Operation timed out'
  );
});
