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
  /** returns what takes the messages, the first one can follow at once */
  onOpen: (channel: TChannel) => (message: Buffer) => void;
  onClose: () => void;
};

type TChannel = {
  send: (message: Buffer) => void;
  /** what the network has not taken yet */
  getBacklog: () => number;
  close: () => void;
};

const getUrl = (serverUrl: string) => {
  const url = new URL(SHARED_SERVICE_PATH, new URL(serverUrl).origin);

  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';

  return url;
};

// both sides count along, so a message that is missing, repeated or out of order
// cannot be read
const createNonces = () => {
  let count = 0n;

  return () => {
    const nonce = Buffer.alloc(12);

    nonce.writeBigUInt64BE(count, 4);
    count += 1n;

    return nonce;
  };
};

const createCipher = (key: Buffer) => {
  const nextNonce = createNonces();

  return (message: Buffer) => {
    const cipher = createCipheriv(CIPHER, key, nextNonce());

    return Buffer.concat([
      cipher.update(message),
      cipher.final(),
      cipher.getAuthTag()
    ]);
  };
};

const createDecipher = (key: Buffer) => {
  const nextNonce = createNonces();

  return (message: Buffer) => {
    if (message.length < TAG_BYTES) throw new Error('Message too short');

    const end = message.length - TAG_BYTES;
    const decipher = createDecipheriv(CIPHER, key, nextNonce(), {
      authTagLength: TAG_BYTES
    });

    decipher.setAuthTag(message.subarray(end));

    return Buffer.concat([
      decipher.update(message.subarray(0, end)),
      decipher.final()
    ]);
  };
};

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
      hkdfSync('sha256', secret, salt, info, KEY_BYTES * 2)
    );
    const ofHost = keys.subarray(0, KEY_BYTES);
    const ofGuest = keys.subarray(KEY_BYTES);

    return {
      encrypt: createCipher(role === 'host' ? ofHost : ofGuest),
      decrypt: createDecipher(role === 'host' ? ofGuest : ofHost)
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
    let decrypt: ((message: Buffer) => Buffer) | undefined;
    let onMessage: ((message: Buffer) => void) | undefined;
    let isReady = false;

    const timeout = setTimeout(
      () => ws.terminate(),
      SHARED_SERVICE_CONNECT_TIMEOUT_MS
    );

    const receive = (data: Buffer, isBinary: boolean) => {
      if (!isReady) {
        if (isBinary || data.toString() !== SHARED_SERVICE_READY_MESSAGE) {
          throw new Error('Unexpected message');
        }

        isReady = true;
        ws.send(hello);

        return;
      }

      if (decrypt) {
        onMessage?.(decrypt(data));

        return;
      }

      const keys = finish(data);

      decrypt = keys.decrypt;
      clearTimeout(timeout);
      keepWebSocketAlive(ws);

      onMessage = onOpen({
        send: (message) => {
          if (ws.readyState === WebSocket.OPEN) ws.send(keys.encrypt(message));
        },
        getBacklog: () => ws.bufferedAmount,
        close: () => ws.close()
      });
      resolve();
    };

    ws.on('message', (data: Buffer, isBinary) => {
      if (ws.readyState !== WebSocket.OPEN) return;

      try {
        receive(data, isBinary);
      } catch {
        // somebody changed it on the way, or the other app speaks another version
        ws.terminate();
      }
    });
    ws.on('error', () => {});
    ws.on('close', () => {
      clearTimeout(timeout);

      if (decrypt) onClose();
      else reject(new Error('Could not connect to the other app'));
    });
  });

export { createKeyExchange, openEncryptedChannel };
export type { TChannel, TChannelOptions };
