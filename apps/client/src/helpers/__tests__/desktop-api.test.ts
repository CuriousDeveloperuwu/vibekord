import { DESKTOP_BRIDGE_VERSION } from '@sharkord/shared';
import { afterAll, describe, expect, mock, test } from 'bun:test';

const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

afterAll(() => {
  if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
  else Reflect.deleteProperty(globalThis, 'window');
});

// the client asks once while it loads, so every app needs a fresh copy of the module
const loadInApp = async (version: number) => {
  const connect = mock((_version: number) => ({}));
  const path = `../desktop-api?app=${version}`;

  globalThis.window = { sharkordDesktop: { version, connect } } as never;

  await import(path);

  return connect;
};

describe('desktop bridge', () => {
  test('speaks the version of every older app that is still supported', async () => {
    for (let version = 1; version <= DESKTOP_BRIDGE_VERSION; version++) {
      expect(await loadInApp(version)).toHaveBeenCalledWith(version);
    }
  });

  test('asks a newer app for its own version', async () => {
    const connect = await loadInApp(DESKTOP_BRIDGE_VERSION + 1);

    expect(connect).toHaveBeenCalledWith(DESKTOP_BRIDGE_VERSION);
  });
});
