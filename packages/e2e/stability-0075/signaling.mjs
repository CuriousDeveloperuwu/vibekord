// Test-only, connection-local tRPC fault injection. Never retain/log raw frames,
// authentication, handshake hashes, other payloads or SDP.
export const offerModes = ['valid', 'absent', 'malformed', 'version-skewed'];
const rpcId = id => typeof id === 'string' || Number.isSafeInteger(id);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const decode = message => {
  if (typeof message !== 'string') return null;
  try { return JSON.parse(message); } catch { return null; }
};
const entries = value => Array.isArray(value) ? value : [value];

export function createHandshakeFault(mode) {
  if (!offerModes.includes(mode)) throw Error('Unknown offer mode');
  const pending = new Map();
  let requests = 0, replies = 0, validOffers = 0, joinRequests = 0, joinOffers = 0, joinReplies = 0, joinConfirmations = 0;
  return {
    outbound(message) {
      for (const entry of entries(decode(message))) {
        if (!object(entry) || entry.method !== 'query' || !rpcId(entry.id)) continue;
        if (entry.params?.path === 'others.handshake') {
          pending.set(entry.id, 'handshake');
          requests++;
        } else if (entry.params?.path === 'others.joinServer') {
          pending.set(entry.id, 'join');
          joinRequests++;
          if (object(entry.params.input) && Object.hasOwn(entry.params.input, 'vibekordOffer')) joinOffers++;
        }
      }
      return message;
    },
    inbound(message) {
      const value = decode(message);
      let changed = false;
      for (const entry of entries(value)) {
        if (!object(entry)) continue;
        const kind = pending.get(entry.id);
        if (!kind) continue;
        pending.delete(entry.id);
        const data = entry.result?.data;
        if (kind === 'join') {
          if (object(data)) {
            joinReplies++;
            if (data.vibekord?.product === 'vibekord' && data.vibekord?.protocol === 1) joinConfirmations++;
          }
          continue;
        }
        // Never invent a response. An error/unknown envelope is not a successful injection.
        if (!object(data) || typeof data.handshakeHash !== 'string' || !Object.hasOwn(data, 'vibekordOffer')) continue;
        replies++;
        if (data.vibekordOffer?.product === 'vibekord' && data.vibekordOffer?.protocol === 1 &&
            Array.isArray(data.vibekordOffer?.capabilities)) validOffers++;
        else continue;
        if (mode === 'absent') delete data.vibekordOffer;
        else if (mode === 'malformed') data.vibekordOffer = { product: 'vibekord', protocol: 1, capabilities: [true] };
        else if (mode === 'version-skewed') data.vibekordOffer = { ...data.vibekordOffer, protocol: 999 };
        else continue;
        changed = true;
      }
      return changed ? JSON.stringify(value) : message;
    },
    evidence: () => ({ mode, requests, replies, validOffers, joinRequests, joinOffers, joinReplies, joinConfirmations })
  };
}

// A fresh connection gets a fresh fault instance. The real server receives
// every request unchanged, and the only modified field is its optional offer.
// Joining without that offer exercises the real server's baseline behavior.
export async function routeSignaling(page, address) {
  const origin = new URL(address);
  origin.protocol = origin.protocol === 'https:' ? 'wss:' : 'ws:';
  let mode = 'valid';
  let connection;
  let count = 0;
  await page.routeWebSocket(url => url.origin === origin.origin && url.pathname === '/', route => {
    const server = route.connectToServer();
    const fault = createHandshakeFault(mode);
    const current = { route, server, fault, ordinal: ++count, closed: false };
    connection = current;
    route.onMessage(message => server.send(fault.outbound(message)));
    server.onMessage(message => route.send(fault.inbound(message)));
    route.onClose((code, reason) => {
      current.closed = true;
      void server.close({ code, reason }).catch(() => undefined);
    });
    server.onClose((code, reason) => {
      current.closed = true;
      void route.close({ code, reason }).catch(() => undefined);
    });
  });
  return {
    current: () => connection ? { ordinal: connection.ordinal, closed: connection.closed, ...connection.fault.evidence() } : null,
    async disconnect(nextMode) {
      if (!offerModes.includes(nextMode) || !connection || connection.closed) throw Error('No active signaling connection');
      mode = nextMode;
      const previous = connection;
      // A server-side service restart close, not an actual server/process crash.
      // Close both ends so the old server socket cannot retain privileges.
      await Promise.all([previous.route.close({ code: 1012 }), previous.server.close({ code: 1012 })]);
      previous.closed = true;
      return previous.ordinal;
    }
  };
}
