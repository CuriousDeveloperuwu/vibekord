import type {
  TDirectPeer,
  TDirectPeerOptions,
  TOpenDirectPeer
} from '../direct-peers';

const LATENCY_MS = 3;

/** stands in for webrtc: two apps find each other by the signals they pass on */
const createPeerNetwork = () => {
  const ends = new Map<string, TEnd>();
  const signals: string[] = [];
  const stunServers: (string | undefined)[] = [];
  let isBlocked = false;
  let nextId = 1;
  let datagrams = 0;

  type TEnd = { options: TDirectPeerOptions; other?: TEnd; isClosed: boolean };

  const later = (action: () => void) => setTimeout(action, LATENCY_MS);

  const deliver = (from: TEnd, data: Buffer) => {
    const { other } = from;

    // whatever is on its way when it is lost never arrives
    later(() => {
      if (!from.isClosed && other && !other.isClosed) {
        other.options.onMessage(data);
      }
    });
  };

  const lose = (end: TEnd) => {
    if (end.isClosed) return;

    end.isClosed = true;
    end.options.onClose();
  };

  const open: TOpenDirectPeer = (options): TDirectPeer => {
    const id = String(nextId++);
    const end: TEnd = { options, isClosed: false };

    ends.set(id, end);
    stunServers.push(options.stunServer);

    const describe = (type: 'offer' | 'answer') =>
      later(() => options.onSignal({ description: { type, sdp: id } }));

    if (options.isInitiator) describe('offer');

    return {
      signal: (signal) => {
        if (!('description' in signal) || isBlocked) return;

        signals.push(signal.description.type);
        end.other = ends.get(signal.description.sdp);

        if (!options.isInitiator) describe('answer');

        later(() => {
          if (!end.isClosed) options.onOpen();
        });
      },
      send: (data, isReliable) => {
        if (!isReliable) datagrams += 1;

        deliver(end, data);
      },
      close: () => {
        const { other } = end;

        end.isClosed = true;

        if (other) later(() => lose(other));
      }
    };
  };

  return {
    open,
    signals,
    stunServers,
    getDatagrams: () => datagrams,
    block: () => {
      isBlocked = true;
    },
    loseAll: () => {
      for (const end of ends.values()) {
        if (end.other) lose(end);
      }
    }
  };
};

export { createPeerNetwork };
