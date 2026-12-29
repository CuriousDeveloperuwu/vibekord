import {
  keepWebSocketAlive,
  SHARED_SERVICE_CONNECT_TIMEOUT_MS,
  SHARED_SERVICE_MAX_MESSAGE_BYTES,
  SHARED_SERVICE_PATH,
  SHARED_SERVICE_READY_MESSAGE,
  UploadHeaders
} from '@sharkord/shared';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync
} from 'node:crypto';
import { WebSocket } from 'ws';
import { createDirectConnection } from './direct-connection';
import type { TOpenDirectPeer } from './direct-peers';
import { createMessageRoutes, type TCipher } from './message-routes';

const CIPHER = 'aes-256-gcm';
const KEY_BYTES = 32;
const TAG_BYTES = 16;
const VERSION = 1;
// what every x25519 public key starts with in its der form
const PUBLIC_KEY_PREFIX = Buffer.from('302a300506032b656e032100', 'hex');

type TChannelRole = 'host' | 'guest';

type TChannelOptions = {
  serverUrl: string;
  ticket: string;
  token: string;
  role: TChannelRole;
  serviceId: string;
  connectionId: string;
  openDirectPeer: TOpenDirectPeer;
  getStunServer: () => string | undefined;
  /** the way to the other app or its ping is another one now */
  onRouteChange: () => void;
  /** the other person would like to connect directly */
  onDirectRequest?: () => void;
  /** returns what takes the messages, the first one can follow at once */
  onOpen: (channel: TChannel) => (message: Buffer) => void;
  onClose: () => void;
};

type TChannel = {
  send: (message: Buffer) => void;
  /** can get lost or arrive out of order on a direct connection */
  sendDatagram: (message: Buffer) => void;
  /** what the network has not taken yet */
  getBacklog: () => number;
  direct: Pick<
    ReturnType<typeof createDirectConnection>,
    'setWanted' | 'request' | 'getState'
  >;
  getPing: () => number | undefined;
  close: () => void;
};

const getUrl = (serverUrl: string) => {
  const url = new URL(SHARED_SERVICE_PATH, new URL(serverUrl).origin);

  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

  return url;
};

const createNonce = (count: number) => {
  const nonce = Buffer.alloc(12);

  nonce.writeBigUInt64BE(BigInt(count), 4);

  return nonce;
};

const seal = (key: Buffer, count: number, message: Buffer) => {
  const cipher = createCipheriv(CIPHER, key, createNonce(count));

  return Buffer.concat([
    cipher.update(message),
    cipher.final(),
    cipher.getAuthTag()
  ]);
};

const open = (key: Buffer, count: number, data: Buffer) => {
  if (data.length < TAG_BYTES) throw new Error('Message too short');

  const end = data.length - TAG_BYTES;
  const decipher = createDecipheriv(CIPHER, key, createNonce(count), {
    authTagLength: TAG_BYTES
  });

  decipher.setAuthTag(data.subarray(end));

  return Buffer.concat([
    decipher.update(data.subarray(0, end)),
    decipher.final()
  ]);
};

// the number of a message is part of it, so one that is missing, repeated or out of
// order cannot be read as another
const createCipher = (sendKey: Buffer, receiveKey: Buffer): TCipher => ({
  seal: (count, message) => seal(sendKey, count, message),
  open: (count, data) => open(receiveKey, count, data)
});

/** new keys for every connection. the private one never leaves this function */
const createKeyExchange = (
  role: TChannelRole,
  serviceId: string,
  connectionId: string
) => {
  const { privateKey, publicKey } = generateKeyPairSync('x25519');
  const der = publicKey.export({ type: 'spki', format: 'der' });
  const own = der.subarray(PUBLIC_KEY_PREFIX.length);

  const finish = (hello: Buffer) => {
    if (hello.length !== KEY_BYTES + 1 || hello[0] !== VERSION) {
      throw new Error('Unknown key exchange');
    }

    const other = hello.subarray(1);
    const secret = diffieHellman({
      privateKey,
      publicKey: createPublicKey({
        key: Buffer.concat([PUBLIC_KEY_PREFIX, other]),
        type: 'spki',
        format: 'der'
      })
    });
    const [hostKey, guestKey] = role === 'host' ? [own, other] : [other, own];
    const salt = createHash('sha256').update(hostKey).update(guestKey).digest();
    const info = `vibekord shared service ${VERSION} ${serviceId} ${connectionId}`;
    const keys = Buffer.from(
      hkdfSync('sha256', secret, salt, info, KEY_BYTES * 4)
    );
    const getKey = (index: number) =>
      keys.subarray(index * KEY_BYTES, (index + 1) * KEY_BYTES);
    const [sending, receiving] = role === 'host' ? [0, 1] : [1, 0];

    return {
      stream: createCipher(getKey(sending), getKey(receiving)),
      datagram: createCipher(getKey(sending + 2), getKey(receiving + 2))
    };
  };

  return { hello: Buffer.concat([Buffer.from([VERSION]), own]), finish };
};

/**
 * Connects this app with another one through the server, which only passes on what it
 * cannot read. Resolves once both have agreed on their keys.
 */
const openEncryptedChannel = ({
  serverUrl,
  ticket,
  token,
  role,
  serviceId,
  connectionId,
  openDirectPeer,
  getStunServer,
  onRouteChange,
  onDirectRequest = () => {},
  onOpen,
  onClose
}: TChannelOptions) =>
  new Promise<void>((resolve, reject) => {
    const { hello, finish } = createKeyExchange(role, serviceId, connectionId);
    const ws = new WebSocket(getUrl(serverUrl), {
      maxPayload: SHARED_SERVICE_MAX_MESSAGE_BYTES,
      perMessageDeflate: false,
      followRedirects: false,
      handshakeTimeout: SHARED_SERVICE_CONNECT_TIMEOUT_MS,
      headers: {
        Authorization: `Bearer ${ticket}`,
        [UploadHeaders.TOKEN]: token
      }
    });
    let connection: ReturnType<typeof connect> | undefined;
    let isReady = false;

    const timeout = setTimeout(
      () => ws.terminate(),
      SHARED_SERVICE_CONNECT_TIMEOUT_MS
    );

    // somebody changed it on the way, or the other app speaks another version
    const attempt = (receiveMessage: () => void) => {
      try {
        receiveMessage();
      } catch {
        ws.terminate();
      }
    };

    const connect = (ciphers: ReturnType<typeof finish>) => {
      const routes = createMessageRoutes({
        ...ciphers,
        sendToServer: (data) => {
          if (ws.readyState === WebSocket.OPEN) ws.send(data);
        },
        onMessage: (message) => onMessage(message),
        onSupported: () => direct.setSupported(),
        onSignal: (signal) => direct.receive(signal),
        onPing: onRouteChange
      });
      const direct = createDirectConnection({
        isInitiator: role === 'guest',
        openPeer: openDirectPeer,
        getStunServer,
        sendSignal: routes.sendSignal,
        setDirect: routes.setDirect,
        onMessage: (data) => attempt(() => routes.receive(data, true)),
        onRequest: onDirectRequest,
        onChange: onRouteChange
      });

      const onMessage = onOpen({
        send: routes.send,
        sendDatagram: routes.sendDatagram,
        getBacklog: () => (routes.isDirect() ? 0 : ws.bufferedAmount),
        direct,
        getPing: routes.getPing,
        close: () => {
          direct.close();
          ws.close();
        }
      });
      routes.start();

      return {
        receive: (data: Buffer) => routes.receive(data, false),
        close: () => {
          direct.close();
          routes.close();
        }
      };
    };

    const receive = (data: Buffer, isBinary: boolean) => {
      if (!isReady) {
        if (isBinary || data.toString() !== SHARED_SERVICE_READY_MESSAGE) {
          throw new Error('Unexpected message');
        }

        isReady = true;
        ws.send(hello);

        return;
      }

      if (connection) {
        connection.receive(data);

        return;
      }

      const ciphers = finish(data);

      clearTimeout(timeout);
      keepWebSocketAlive(ws);
      connection = connect(ciphers);
      resolve();
    };

    ws.on('message', (data: Buffer, isBinary) => {
      if (ws.readyState !== WebSocket.OPEN) return;

      attempt(() => receive(data, isBinary));
    });
    ws.on('error', () => {});
    ws.on('close', () => {
      clearTimeout(timeout);

      if (!connection) {
        reject(new Error('Could not connect to the other app'));

        return;
      }

      connection.close();
      onClose();
    });
  });

export { createKeyExchange, openEncryptedChannel };
export type { TChannel, TChannelOptions };
