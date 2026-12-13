import type { TVibekordNegotiation } from '@sharkord/shared';

// The actual socket is the key, not the user ID. Reconnects and other sessions
// of the same account do not inherit capabilities. Weak keys need no timer.
const negotiations = new WeakMap<object, TVibekordNegotiation>();

export const setConnectionNegotiation = (
  socket: object | undefined,
  negotiation: TVibekordNegotiation | null
) => {
  if (!socket) return;
  if (negotiation) negotiations.set(socket, negotiation);
  else negotiations.delete(socket);
};

export const getConnectionNegotiation = (socket: object | undefined) =>
  socket ? negotiations.get(socket) : undefined;
