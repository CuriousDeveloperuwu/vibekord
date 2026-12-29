import { ipcRenderer } from 'electron';
import {
  DirectPeerChannel,
  type TDirectPeerCommand,
  type TDirectPeerEvent,
  type TDirectPeerSignal
} from '../shared/direct-peers';

const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;
const LOW_BUFFERED_BYTES = 1024 * 1024;
// a late datagram is worth nothing to a game, so it is dropped instead of queued
const MAX_BUFFERED_DATAGRAM_BYTES = 256 * 1024;
// a short gap, such as a change of the wifi access point, is not the end yet
const DISCONNECTED_MS = 2_000;

type TPeer = {
  signal: (signal: TDirectPeerSignal) => void;
  send: (data: Uint8Array<ArrayBuffer>, isReliable: boolean) => void;
  close: () => void;
};

const peers = new Map<number, TPeer>();

const report = (event: TDirectPeerEvent) =>
  ipcRenderer.send(DirectPeerChannel.EVENT, event);

const openPeer = (
  peerId: number,
  isInitiator: boolean,
  stunServer: string | undefined
): TPeer => {
  const connection = new RTCPeerConnection({
    iceServers: stunServer ? [{ urls: stunServer }] : []
  });
  const stream = connection.createDataChannel('stream', {
    negotiated: true,
    id: 0
  });
  const datagrams = connection.createDataChannel('datagrams', {
    negotiated: true,
    id: 1,
    ordered: false,
    maxRetransmits: 0
  });
  const waiting: Uint8Array<ArrayBuffer>[] = [];
  let signals: Promise<unknown> = Promise.resolve();
  let disconnected: ReturnType<typeof setTimeout> | undefined;

  const close = () => {
    clearTimeout(disconnected);
    connection.close();
    peers.delete(peerId);
  };

  const fail = () => {
    if (!peers.has(peerId)) return;

    close();
    report({ peerId, type: 'close' });
  };

  const describe = async () => {
    await connection.setLocalDescription();

    const description = connection.localDescription;

    if (!description) return;

    report({
      peerId,
      type: 'signal',
      signal: {
        description: {
          type: description.type === 'offer' ? 'offer' : 'answer',
          sdp: description.sdp
        }
      }
    });
  };

  // one after the other, a candidate is worth nothing before the description
  const enqueue = (step: () => Promise<unknown>) => {
    signals = signals.then(step).catch(fail);
  };

  const receiveSignal = async (signal: TDirectPeerSignal) => {
    if ('candidate' in signal) {
      // one that this computer cannot use does not spoil the others
      await connection.addIceCandidate(signal.candidate).catch(() => {});

      return;
    }

    await connection.setRemoteDescription(signal.description);

    if (signal.description.type === 'offer') await describe();
  };

  const flush = () => {
    while (stream.bufferedAmount < MAX_BUFFERED_BYTES) {
      const data = waiting.shift();

      if (!data) return;

      stream.send(data);
    }
  };

  connection.addEventListener('icecandidate', ({ candidate }) => {
    if (!candidate) return;

    report({
      peerId,
      type: 'signal',
      signal: {
        candidate: {
          candidate: candidate.candidate,
          sdpMid: candidate.sdpMid,
          sdpMLineIndex: candidate.sdpMLineIndex
        }
      }
    });
  });
  connection.addEventListener('connectionstatechange', () => {
    clearTimeout(disconnected);

    if (connection.connectionState === 'failed') {
      fail();
    } else if (connection.connectionState === 'disconnected') {
      disconnected = setTimeout(fail, DISCONNECTED_MS);
    }
  });

  stream.bufferedAmountLowThreshold = LOW_BUFFERED_BYTES;
  stream.addEventListener('bufferedamountlow', flush);

  for (const channel of [stream, datagrams]) {
    channel.binaryType = 'arraybuffer';
    channel.addEventListener('close', fail);
    channel.addEventListener('message', ({ data }) => {
      if (data instanceof ArrayBuffer) {
        report({ peerId, type: 'message', data: new Uint8Array(data) });
      }
    });
    channel.addEventListener('open', () => {
      if (
        stream.readyState === 'open' &&
        datagrams.readyState === 'open' &&
        peers.has(peerId)
      ) {
        report({ peerId, type: 'open' });
      }
    });
  }

  if (isInitiator) enqueue(describe);

  return {
    signal: (signal) => enqueue(() => receiveSignal(signal)),
    send: (data, isReliable) => {
      if (isReliable) {
        waiting.push(data);
        flush();
      } else if (datagrams.bufferedAmount < MAX_BUFFERED_DATAGRAM_BYTES) {
        datagrams.send(data);
      }
    },
    close
  };
};

ipcRenderer.on(
  DirectPeerChannel.COMMAND,
  (_event, command: TDirectPeerCommand) => {
    const { peerId } = command;

    if (command.type === 'open') {
      const { isInitiator, stunServer } = command;

      try {
        peers.set(peerId, openPeer(peerId, isInitiator, stunServer));
      } catch {
        report({ peerId, type: 'close' });
      }

      return;
    }

    const peer = peers.get(peerId);

    if (!peer) return;

    if (command.type === 'signal') peer.signal(command.signal);
    else if (command.type === 'close') peer.close();
    else {
      try {
        peer.send(new Uint8Array(command.data), command.isReliable);
      } catch {
        peer.close();
        report({ peerId, type: 'close' });
      }
    }
  }
);

ipcRenderer.send(DirectPeerChannel.READY);
