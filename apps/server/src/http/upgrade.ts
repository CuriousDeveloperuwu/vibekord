import { UploadHeaders } from '@sharkord/shared';
import { STATUS_CODES, type IncomingMessage } from 'http';
import type { Duplex } from 'stream';

const refuseUpgrade = (socket: Duplex, status: number) => {
  if (socket.destroyed || !socket.writable) return;

  socket.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`
  );
};

const getHeader = (req: IncomingMessage, name: string) => {
  const value = req.headers[name];

  return typeof value === 'string' ? value : '';
};

/** the ticket the desktop app was given, and the login it belongs to */
const getUpgradeAccess = (req: IncomingMessage) => {
  const authorization = getHeader(req, 'authorization');
  const [, ticket = ''] = /^Bearer ([0-9a-f]{64})$/.exec(authorization) ?? [];

  return { ticket, token: getHeader(req, UploadHeaders.TOKEN) };
};

export { getHeader, getUpgradeAccess, refuseUpgrade };
