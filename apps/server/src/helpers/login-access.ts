import {
  closeLoginTunnels,
  closeRevokedTunnels,
  closeUserTunnels
} from '../plugins/tunnel-connections';
import {
  endLoginSharing,
  endRevokedSharing,
  endUserSharing
} from '../runtimes/shared-services';

const RECONNECT_MS = 30_000;

type TLoginSession = {
  sockets: Set<object>;
  // set while the login has no connection and may still come back
  removal?: ReturnType<typeof setTimeout>;
};

const sessions = new Map<string, TLoginSession>();
const socketTokens = new WeakMap<object, string>();

const endLogin = (token: string) => {
  clearTimeout(sessions.get(token)?.removal);
  sessions.delete(token);

  closeLoginTunnels(token);
  endLoginSharing(token);
};

const markLoginOnline = (socket: object | undefined, token: string) => {
  if (!socket) return;

  const session = sessions.get(token) ?? { sockets: new Set() };

  clearTimeout(session.removal);

  session.removal = undefined;
  session.sockets.add(socket);
  sessions.set(token, session);
  socketTokens.set(socket, token);
};

// a short interruption must not end what is open, the app connects again by itself
const markLoginOffline = (socket: object) => {
  const token = socketTokens.get(socket);
  const session = token === undefined ? undefined : sessions.get(token);

  if (token === undefined || !session) return;
  if (!session.sockets.delete(socket) || session.sockets.size > 0) return;

  session.removal = setTimeout(() => endLogin(token), RECONNECT_MS);
};

const endLoginAccess = (socket: object) => {
  const token = socketTokens.get(socket);

  if (token !== undefined) endLogin(token);
};

const isLoginActive = (token: string) => sessions.has(token);

const endUserAccess = (userId: number) => {
  closeUserTunnels(userId);
  endUserSharing(userId);
};

/** for changes of roles */
const endRevokedAccess = async () => {
  await Promise.all([closeRevokedTunnels(), endRevokedSharing()]);
};

export {
  endLoginAccess,
  endRevokedAccess,
  endUserAccess,
  isLoginActive,
  markLoginOffline,
  markLoginOnline,
  RECONNECT_MS
};
