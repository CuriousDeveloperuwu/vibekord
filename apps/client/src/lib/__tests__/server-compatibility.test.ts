import { afterEach, describe, expect, test } from 'bun:test';
import {
  canUseBundledClient,
  isServerAtLeast,
  setMessagePinned,
  setServerVersion
} from '../server-compatibility';
import type { getTRPCClient } from '../trpc';

afterEach(() => setServerVersion(''));

describe('bundled interface', () => {
  test('is used for the Sharkord versions it was checked against', () => {
    expect(canUseBundledClient('0.0.34', '0.0.35', false)).toBe(true);
    expect(canUseBundledClient('0.0.35', '0.0.35-rc.1', false)).toBe(true);
  });

  test('leaves unknown versions to the interface of the server', () => {
    for (const version of ['0.0.33', '0.0.36', '0.1.0', '0.0.0-dev', ''])
      expect(canUseBundledClient(version, '0.0.35', false)).toBe(false);
  });

  test('leaves a newer Vibekord server to its own interface', () => {
    expect(canUseBundledClient('0.0.34-rc.12', '0.0.35', true)).toBe(true);
    expect(canUseBundledClient('0.0.35-rc.1', '0.0.35-rc.1', true)).toBe(true);
    expect(canUseBundledClient('0.0.35-rc.2', '0.0.35-rc.1', true)).toBe(false);
    expect(canUseBundledClient('0.0.35', '0.0.35-rc.1', true)).toBe(false);
  });
});

test('release candidates speak the protocol of their release', () => {
  setServerVersion('0.0.35-rc.1');
  expect(isServerAtLeast('0.0.35')).toBe(true);
  setServerVersion('0.0.34-rc.12');
  expect(isServerAtLeast('0.0.35')).toBe(false);
  setServerVersion('0.0.0-dev');
  expect(isServerAtLeast('0.0.35')).toBe(true);
});

test('pins through the call the server knows', async () => {
  const calls: unknown[] = [];
  const record = (name: string) => ({
    mutate: async (input: unknown) => {
      calls.push([name, input]);
    }
  });
  const trpc = {
    messages: { setPinned: record('setPinned'), togglePin: record('togglePin') }
  } as unknown as ReturnType<typeof getTRPCClient>;

  setServerVersion('0.0.34');
  await setMessagePinned(trpc, { messageId: 1, pinned: true });
  setServerVersion('0.0.35');
  await setMessagePinned(trpc, { messageId: 2, pinned: false });

  expect(calls).toEqual([
    ['togglePin', { messageId: 1 }],
    ['setPinned', { messageId: 2, pinned: false }]
  ]);
});
