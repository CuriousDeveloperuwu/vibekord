import {
  isSameSharedServicePort,
  type TSharedServicePort
} from '@sharkord/shared';
import { createSocket, type Socket as TUdpSocket } from 'node:dgram';
import {
  connect,
  createServer,
  type Server,
  type Socket as TTcpSocket
} from 'node:net';
import type { TChannel } from './encrypted-channel';

const HOST = '127.0.0.1';
const CHUNK_BYTES = 16 * 1024;
// how much may be on its way per tcp connection before the program has to wait
const WINDOW_BYTES = 1024 * 1024;
// a late datagram is worth nothing to a game, so it is dropped instead of queued
const MAX_UDP_BACKLOG_BYTES = 512 * 1024;
const UDP_IDLE_MS = 60_000;
// until then they do not get lost, so none arrives before its link is open
const UDP_SETTLED_MS = 1_000;
const MAX_LINKS = 256;
const HEADER_BYTES = 5;
const MAX_ID = 0xffffffff;

enum MessageType {
  OPEN = 1,
  DATA = 2,
  // nothing more comes from there, the other direction stays open
  END = 3,
  ACK = 4,
  CLOSED = 5
}

type TLink = {
  write: (data: Buffer) => void;
  acknowledge: (bytes: number) => void;
  end: () => void;
  /** closes after everything that was received has been handed over */
  finish: () => void;
  destroy: () => void;
};

type TSend = Pick<TChannel, 'send' | 'sendDatagram' | 'getBacklog'>;

const createMessage = (
  type: MessageType,
  id: number,
  data: Buffer = Buffer.alloc(0)
) => {
  const header = Buffer.alloc(HEADER_BYTES);

  header.writeUInt8(type);
  header.writeUInt32BE(id, 1);

  return Buffer.concat([header, data]);
};

const createLinks = ({ send, sendDatagram, getBacklog }: TSend) => {
  const links = new Map<number, TLink>();
  // a link can be gone while its socket still hands over the rest
  const sockets = new Set<TTcpSocket>();

  const report = (type: MessageType, id: number, data?: Buffer) => {
    if (links.has(id)) send(createMessage(type, id, data));
  };

  const drop = (id: number) => {
    const link = links.get(id);

    if (!link) return;

    report(MessageType.CLOSED, id);
    links.delete(id);
    link.destroy();
  };

  const addTcp = (id: number, socket: TTcpSocket) => {
    let unacknowledged = 0;

    sockets.add(socket);
    socket.setNoDelay(true);
    socket.on('data', (data) => {
      for (let at = 0; at < data.length; at += CHUNK_BYTES) {
        report(MessageType.DATA, id, data.subarray(at, at + CHUNK_BYTES));
      }

      unacknowledged += data.length;

      if (unacknowledged > WINDOW_BYTES) socket.pause();
    });
    socket.on('end', () => report(MessageType.END, id));
    socket.on('error', () => {});
    socket.on('close', () => {
      sockets.delete(socket);
      drop(id);
    });

    links.set(id, {
      write: (data) => {
        socket.write(data, () => {
          const size = Buffer.alloc(4);

          size.writeUInt32BE(data.length);
          report(MessageType.ACK, id, size);
        });
      },
      acknowledge: (bytes) => {
        unacknowledged -= bytes;

        if (unacknowledged <= WINDOW_BYTES) socket.resume();
      },
      end: () => socket.end(),
      finish: () => socket.destroySoon(),
      destroy: () => socket.destroy()
    });
  };

  const addUdp = (
    id: number,
    write: (data: Buffer) => void,
    close: () => void
  ) => {
    const openedAt = Date.now();
    let timer: ReturnType<typeof setTimeout>;

    const touch = () => {
      clearTimeout(timer);
      timer = setTimeout(() => drop(id), UDP_IDLE_MS);
    };
    const destroy = () => {
      clearTimeout(timer);
      close();
    };

    touch();
    links.set(id, {
      write: (data) => {
        touch();
        write(data);
      },
      acknowledge: () => {},
      end: () => {},
      finish: destroy,
      destroy
    });

    return {
      forward: (data: Buffer) => {
        touch();

        if (!links.has(id) || getBacklog() > MAX_UDP_BACKLOG_BYTES) return;

        const message = createMessage(MessageType.DATA, id, data);

        if (Date.now() - openedAt < UDP_SETTLED_MS) send(message);
        else sendDatagram(message);
      }
    };
  };

  /** false for a message that opens a link, which is up to the side that is asked */
  const receive = (message: Buffer) => {
    const type = message.readUInt8();
    const id = message.readUInt32BE(1);
    const data = message.subarray(HEADER_BYTES);

    if (type === MessageType.OPEN) return false;

    const link = links.get(id);

    if (!link) return true;

    if (type === MessageType.DATA) link.write(data);
    else if (type === MessageType.ACK) link.acknowledge(data.readUInt32BE());
    else if (type === MessageType.END) link.end();
    else if (type === MessageType.CLOSED) {
      links.delete(id);
      link.finish();
    }

    return true;
  };

  const close = () => {
    for (const id of [...links.keys()]) drop(id);
    for (const socket of sockets) socket.destroy();
  };

  return {
    links,
    addTcp,
    addUdp,
    receive,
    close,
    isFull: () => links.size >= MAX_LINKS
  };
};

const writePort = ({ protocol, port }: TSharedServicePort) => {
  const data = Buffer.alloc(3);

  data.writeUInt8(protocol === 'tcp' ? 0 : 1);
  data.writeUInt16BE(port, 1);

  return data;
};

const readPort = (data: Buffer): TSharedServicePort => ({
  protocol: data.readUInt8() === 0 ? 'tcp' : 'udp',
  port: data.readUInt16BE(1)
});

/** the side that shares. it only ever connects to the ports approved on this computer */
const createHostLinks = (
  channel: TSend,
  approved: readonly TSharedServicePort[]
) => {
  const links = createLinks(channel);

  const open = (id: number, port: TSharedServicePort) => {
    const isApproved = approved.some((entry) =>
      isSameSharedServicePort(entry, port)
    );

    if (links.links.has(id)) return;

    if (!isApproved || links.isFull()) {
      channel.send(createMessage(MessageType.CLOSED, id));

      return;
    }

    if (port.protocol === 'tcp') {
      links.addTcp(
        id,
        connect({ host: HOST, port: port.port, allowHalfOpen: true })
      );

      return;
    }

    // a socket per player, so that the game can tell them apart
    const socket = createSocket('udp4');
    const waiting: Buffer[] = [];
    let isConnected = false;
    let isClosed = false;

    const { forward } = links.addUdp(
      id,
      (data) => {
        if (isConnected) socket.send(data);
        else waiting.push(data);
      },
      () => {
        isClosed = true;
        socket.close();
      }
    );

    // nothing listens there yet, the player just tries again
    socket.on('error', () => {});
    socket.on('message', forward);
    // connected, so it takes answers from the game only
    socket.connect(port.port, HOST, () => {
      if (isClosed) return;

      isConnected = true;

      for (const data of waiting.splice(0)) socket.send(data);
    });
  };

  return {
    receive: (message: Buffer) => {
      if (links.receive(message)) return;

      open(message.readUInt32BE(1), readPort(message.subarray(HEADER_BYTES)));
    },
    close: links.close
  };
};

type TListener = {
  /** programs that connect before this just wait */
  attach: (channel: TSend) => { receive: (message: Buffer) => void };
  close: () => void;
};

/**
 * Opens ports here, all of them on one loopback address. They lead to the shared ones in
 * the same order. Resolves with nothing when another program has one of them.
 */
const listenOnPorts = async (
  address: string,
  ports: readonly TSharedServicePort[],
  sharedPorts: readonly TSharedServicePort[] = ports
): Promise<TListener | undefined> => {
  const servers: (Server | TUdpSocket)[] = [];
  let links: ReturnType<typeof createLinks> | undefined;
  let channel: TSend | undefined;
  let nextId = 1;

  const openLink = (port: TSharedServicePort, add: (id: number) => void) => {
    if (!links || !channel || links.isFull() || nextId > MAX_ID) return false;

    const id = nextId++;

    channel.send(createMessage(MessageType.OPEN, id, writePort(port)));
    add(id);

    return true;
  };

  const listenTcp = (port: TSharedServicePort, shared: TSharedServicePort) =>
    new Promise<void>((resolve, reject) => {
      const server = createServer({ allowHalfOpen: true }, (socket) => {
        const isOpen = openLink(shared, (id) => links?.addTcp(id, socket));

        if (!isOpen) socket.destroy();
      });

      servers.push(server);
      server.once('error', reject);
      server.listen({ host: address, port: port.port, exclusive: true }, () =>
        resolve()
      );
    });

  const listenUdp = (port: TSharedServicePort, shared: TSharedServicePort) =>
    new Promise<void>((resolve, reject) => {
      const server = createSocket('udp4');
      const flows = new Map<string, (data: Buffer) => void>();

      server.on('message', (data, from) => {
        const key = `${from.address}:${from.port}`;

        if (!flows.has(key)) {
          openLink(shared, (id) => {
            const flow = links?.addUdp(
              id,
              (answer) => server.send(answer, from.port, from.address),
              () => flows.delete(key)
            );

            if (flow) flows.set(key, flow.forward);
          });
        }

        flows.get(key)?.(data);
      });

      servers.push(server);
      server.on('error', reject);
      server.bind({ address, port: port.port, exclusive: true }, () =>
        resolve()
      );
    });

  const closeServers = () => {
    for (const server of servers.splice(0)) {
      try {
        server.close();
      } catch {
        // it never got to listen
      }
    }
  };

  try {
    for (const [index, port] of ports.entries()) {
      const shared = sharedPorts[index] ?? port;

      await (port.protocol === 'tcp'
        ? listenTcp(port, shared)
        : listenUdp(port, shared));
    }
  } catch {
    closeServers();

    return undefined;
  }

  return {
    attach: (nextChannel) => {
      channel = nextChannel;
      links = createLinks(nextChannel);

      return { receive: links.receive };
    },
    close: () => {
      links?.close();
      closeServers();
    }
  };
};

export { createHostLinks, listenOnPorts, MessageType, UDP_IDLE_MS };
export type { TListener };
