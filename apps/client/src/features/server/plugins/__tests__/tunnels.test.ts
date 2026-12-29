import type { TDesktopBridge, TDesktopTunnel } from '@sharkord/shared';
import {
  afterAll,
  afterEach,
  describe,
  expect,
  mock,
  spyOn,
  test
} from 'bun:test';
const tunnel: TDesktopTunnel = {
  pluginId: 'plugin',
  tunnelId: 'a',
  port: 38281,
  connections: 0,
  failed: false
};

// the client looks for the app while it loads
const fakes = (['window', 'document'] as const).filter(
  (name) => !(name in globalThis)
);

for (const name of fakes) {
  Object.defineProperty(globalThis, name, {
    value: new EventTarget(),
    configurable: true
  });
}

const desktopApiModule = await import('@/helpers/desktop-api');
const trpcModule = await import('@/lib/trpc');
const { closeTunnel, getTunnelKey, getTunnels, openTunnel, setOpenTunnels } =
  await import('../tunnels');

afterAll(() => {
  for (const name of fakes) Reflect.deleteProperty(globalThis, name);
});

const setup = (
  openLocal: () => Promise<TDesktopTunnel | null>,
  openRemote = async () => ({ id: 'a', name: 'Session', preferredPort: 38281 })
) => {
  const open = mock(openLocal);
  const close = mock(async () => {});

  spyOn(desktopApiModule, 'getDesktopApi').mockReturnValue({
    openTunnel: open,
    closeTunnel: close
  } as unknown as TDesktopBridge);
  spyOn(trpcModule, 'getTRPCClient').mockReturnValue({
    plugins: { openTunnel: { mutate: openRemote } }
  } as unknown as ReturnType<typeof trpcModule.getTRPCClient>);

  return { open, close };
};

const getAttempt = () => {
  const { attempts } = getTunnels();

  return attempts[getTunnelKey('plugin', 'a')];
};

afterEach(async () => {
  setOpenTunnels([]);
  await closeTunnel('plugin', 'a');
  mock.restore();
});

describe('plugin tunnels', () => {
  test('hands the name and the wished port to the app', async () => {
    const { open } = setup(async () => tunnel);

    await openTunnel('plugin', 'Plugin', 'a');

    expect(open).toHaveBeenCalledWith({
      pluginId: 'plugin',
      pluginName: 'Plugin',
      tunnelId: 'a',
      name: 'Session',
      preferredPort: 38281
    });
    expect(getAttempt()).toBeUndefined();
  });

  test('opens once while the user is being asked', async () => {
    let answer = (_tunnel: TDesktopTunnel | null) => {};
    const { open } = setup(() => new Promise((resolve) => (answer = resolve)));
    const first = openTunnel('plugin', 'Plugin', 'a');

    await openTunnel('plugin', 'Plugin', 'a');
    await Bun.sleep(0);

    expect(getAttempt()).toEqual({ status: 'connecting' });

    answer(tunnel);
    await first;

    expect(open).toHaveBeenCalledTimes(1);
  });

  test('tells when the user said no', async () => {
    setup(async () => null);

    await openTunnel('plugin', 'Plugin', 'a');

    expect(getAttempt()?.status).toBe('error');
  });

  test('does not ask the user when the server refuses', async () => {
    const { open } = setup(
      async () => tunnel,
      async () => {
        throw new Error('No access');
      }
    );

    await openTunnel('plugin', 'Plugin', 'a');

    expect(open).not.toHaveBeenCalled();
    expect(getAttempt()?.status).toBe('error');
  });

  test('forgets the error on close', async () => {
    const { close } = setup(async () => null);

    await openTunnel('plugin', 'Plugin', 'a');
    await closeTunnel('plugin', 'a');

    expect(close).toHaveBeenCalledWith('plugin', 'a');
    expect(getAttempt()).toBeUndefined();
  });
});
