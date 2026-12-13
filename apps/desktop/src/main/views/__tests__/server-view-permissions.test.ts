import { describe, expect, test } from 'bun:test';
import type { Session, WebContents } from 'electron';
import {
  isSameOrigin,
  registerServerViewPermissions
} from '../server-view-permissions';

type TRequestHandler = NonNullable<
  Parameters<Session['setPermissionRequestHandler']>[0]
>;
type TCheckHandler = NonNullable<
  Parameters<Session['setPermissionCheckHandler']>[0]
>;

const server = {
  id: 'test',
  name: 'Test',
  url: 'https://server.example',
  iconUrl: null
};
const contents = { getURL: () => 'https://client.example/room' } as WebContents;

const setup = (allowed: boolean) => {
  let request: TRequestHandler | undefined;
  let check: TCheckHandler | undefined;
  const external: string[] = [];
  const requested: string[] = [];
  registerServerViewPermissions({
    serverSession: {
      setPermissionRequestHandler: (handler) => {
        request = handler ?? undefined;
      },
      setPermissionCheckHandler: (handler) => {
        check = handler ?? undefined;
      }
    },
    server,
    serversLogger: {
      warn: () => undefined,
      info: () => undefined,
      error: () => undefined
    },
    requestMediaAccess: async (target) => {
      requested.push(target.id);
      return allowed;
    },
    isMediaAllowed: (id) => id === server.id && allowed,
    openExternal: (_target, url) => {
      external.push(url);
    }
  });
  if (!request || !check) throw new Error('Permission handlers missing');
  const requestHandler: TRequestHandler = request;
  const checkHandler: TCheckHandler = check;
  const ask = (
    permission: Parameters<TRequestHandler>[1],
    requestingUrl: string,
    externalURL?: string
  ) =>
    new Promise<boolean>((resolve) => {
      requestHandler(contents, permission, resolve, {
        requestingUrl,
        ...(externalURL === undefined ? {} : { externalURL })
      } as Parameters<TRequestHandler>[3]);
    });
  return { ask, check: checkHandler, external, requested };
};

describe('server view permissions', () => {
  test('compares origins, not paths, and rejects invalid URLs', () => {
    expect(
      isSameOrigin('https://client.example/a', 'https://client.example/b')
    ).toBe(true);
    expect(
      isSameOrigin('https://client.example', 'https://client.example:444')
    ).toBe(false);
    expect(
      isSameOrigin('http://client.example', 'https://client.example')
    ).toBe(false);
    expect(isSameOrigin('invalid', 'https://client.example')).toBe(false);
  });

  test('uses the loaded page origin and denies unlisted permissions', async () => {
    const { ask, check, requested } = setup(true);
    expect(await ask('notifications', 'https://client.example')).toBe(true);
    expect(await ask('notifications', server.url)).toBe(false);
    expect(await ask('geolocation', 'https://client.example')).toBe(false);
    expect(
      check(
        contents,
        'notifications',
        'https://client.example',
        {} as Parameters<TCheckHandler>[3]
      )
    ).toBe(true);
    expect(
      check(
        null,
        'notifications',
        'https://client.example',
        {} as Parameters<TCheckHandler>[3]
      )
    ).toBe(false);
    expect(requested).toEqual([]);
  });

  test('keeps media consent separate from the origin allowlist', async () => {
    for (const allowed of [true, false]) {
      const { ask, check, requested } = setup(allowed);
      expect(await ask('media', 'https://client.example')).toBe(allowed);
      expect(await ask('media', server.url)).toBe(false);
      expect(
        check(
          contents,
          'media',
          'https://client.example',
          {} as Parameters<TCheckHandler>[3]
        )
      ).toBe(allowed);
      expect(requested).toEqual([server.id]);
    }
  });

  test('denies Electron external opening and delegates to the existing link policy', async () => {
    const { ask, external } = setup(true);
    expect(
      await ask(
        'openExternal',
        'https://client.example',
        'https://external.example'
      )
    ).toBe(false);
    expect(external).toEqual(['https://external.example']);
  });
});
