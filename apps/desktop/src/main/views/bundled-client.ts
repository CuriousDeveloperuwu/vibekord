import { app, net, type Session } from 'electron';
import { readFileSync } from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import {
  parseClientEntry,
  type TBundledClientEntry
} from '../../shared/bundled-client';
import { createLogger } from '../logs/logger';
import { CLIENT_SCHEME } from '../startup/shell-protocol';

const logger = createLogger('client');
const CLIENT_PATH = path.join(__dirname, '../client');

let entry: TBundledClientEntry | null | undefined;

const getClientEntry = () => {
  if (entry !== undefined) return entry;

  try {
    entry = parseClientEntry(
      readFileSync(path.join(CLIENT_PATH, 'index.html'), 'utf8'),
      `${CLIENT_SCHEME}://app/${app.getVersion()}/`
    );
  } catch {
    // a development run without a client build uses each server's own interface
    logger.warn('no bundled interface found');
    entry = null;
  }

  return entry;
};

const handleClientRequest = async (request: Request) => {
  const { pathname } = new URL(request.url);
  const [, version, ...segments] = decodeURIComponent(pathname).split('/');
  const filePath = path.join(CLIENT_PATH, ...segments);
  const relative = path.relative(CLIENT_PATH, filePath);

  if (
    request.method !== 'GET' ||
    version !== app.getVersion() ||
    !relative ||
    relative.startsWith('..') ||
    path.isAbsolute(relative)
  ) {
    return new Response(null, { status: 404 });
  }

  const file = await net.fetch(pathToFileURL(filePath).toString());
  const headers = new Headers(file.headers);

  // the page keeps the server's origin, its modules and worklets come from here
  headers.set('Access-Control-Allow-Origin', '*');

  return new Response(file.body, { status: file.status, headers });
};

// The page itself still comes from the server, and with it the origin that
// logins, storage, uploads and plugins depend on. Only the interface code is
// blocked, the preload puts the bundled one in its place.
const installBundledClient = (
  serverSession: Session,
  serverUrl: string,
  isActive: () => boolean
) => {
  if (!serverSession.protocol.isProtocolHandled(CLIENT_SCHEME)) {
    serverSession.protocol.handle(CLIENT_SCHEME, handleClientRequest);
  }

  serverSession.webRequest.onBeforeRequest(
    { urls: [`${new URL(serverUrl).origin}/assets/*`] },
    (_details, callback) => callback({ cancel: isActive() })
  );
};

export { getClientEntry, installBundledClient };
