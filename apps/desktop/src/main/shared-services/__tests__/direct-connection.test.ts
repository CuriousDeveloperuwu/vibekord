import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import {
  CONNECT_TIMEOUT_MS,
  COOLDOWN_MS,
  createDirectConnection,
  RETRY_DELAYS_MS,
  type TSignal
} from '../direct-connection';
import type { TDirectPeerOptions } from '../direct-peers';

const OFFER = { description: { type: 'offer' as const, sdp: 'offer' } };

describe('direct connection', () => {
  let peers: (TDirectPeerOptions & { signals: unknown[]; isClosed: boolean })[];
  let sent: TSignal[];
  let ways: boolean[];
  let requests: number;

  const create = (isInitiator: boolean) =>
    createDirectConnection({
      isInitiator,
      openPeer: (options) => {
        const peer = { ...options, signals: [] as unknown[], isClosed: false };

        peers.push(peer);

        return {
          signal: (signal) => peer.signals.push(signal),
          send: () => {},
          close: () => {
            peer.isClosed = true;
          }
        };
      },
      getStunServer: () => undefined,
      sendSignal: (signal) => sent.push(signal),
      setDirect: (peer) => ways.push(!!peer),
      onMessage: () => {},
      onRequest: () => {
        requests += 1;
      },
      onChange: () => {}
    });

  const createGuest = () => {
    const connection = create(true);

    connection.setSupported();
    connection.setWanted(true);
    connection.receive({ type: 'want', isWanted: true });
    jest.advanceTimersByTime(0);

    return connection;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    peers = [];
    sent = [];
    ways = [];
    requests = 0;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('should wait longer after every try that failed', () => {
    const { getState } = createGuest();

    expect(peers).toHaveLength(1);

    for (const [index, delay] of RETRY_DELAYS_MS.entries()) {
      jest.advanceTimersByTime(CONNECT_TIMEOUT_MS);
      expect(getState().status).toBe('failed');
      expect(peers[index]?.isClosed).toBe(true);
      jest.advanceTimersByTime(delay - 1);
      expect(peers).toHaveLength(index + 1);
      jest.advanceTimersByTime(1);
      expect(peers).toHaveLength(index + 2);
    }

    // it never went anywhere else
    expect(ways).toEqual([]);
  });

  test('should come back soon after a lost connection', () => {
    const { getState } = createGuest();

    peers[0]?.onOpen();
    expect(getState().status).toBe('active');
    peers[0]?.onClose();
    expect(getState().status).toBe('failed');
    expect(ways).toEqual([true, false]);
    jest.advanceTimersByTime(RETRY_DELAYS_MS[0]!);
    peers[1]?.onOpen();
    expect(getState().status).toBe('active');
  });

  test('should not start over and over when somebody keeps switching', () => {
    const connection = createGuest();

    peers[0]?.onOpen();

    for (let turn = 0; turn < 5; turn++) {
      connection.setWanted(false);
      connection.setWanted(true);
    }

    expect(peers).toHaveLength(1);
    jest.advanceTimersByTime(COOLDOWN_MS);
    expect(peers).toHaveLength(2);
  });

  test('should tell the other side first when it is turned off', () => {
    const connection = createGuest();

    peers[0]?.onOpen();
    connection.setWanted(false);
    expect(sent.at(-1)).toEqual({ type: 'want', isWanted: false });
    expect(peers[0]?.isClosed).toBe(true);
    expect(ways).toEqual([true, false]);
  });

  test('should only answer while both want it', () => {
    const host = create(false);
    const offer = { type: 'peer', attempt: 1, signal: OFFER };

    host.setSupported();
    host.receive(offer);
    host.receive({ type: 'want', isWanted: true });
    host.receive(offer);
    expect(peers).toEqual([]);

    host.setWanted(true);
    host.receive(offer);
    expect(peers[0]?.signals).toEqual([OFFER]);

    // a new try replaces the last one, which can no longer say anything
    host.receive({ ...offer, attempt: 2 });
    host.receive(offer);
    expect(peers).toHaveLength(2);
    expect(peers[0]?.isClosed).toBe(true);
    expect(peers[1]?.signals).toEqual([OFFER]);

    peers[0]?.onOpen();
    expect(ways).toEqual([]);
  });

  test('should pass on that the other side wants to change over', () => {
    const host = create(false);

    // an older app, or somebody who does not allow it
    host.setWanted(true);
    host.request();
    expect(sent).toEqual([]);

    host.setSupported();
    host.request();
    expect(sent).toEqual([
      { type: 'want', isWanted: true },
      { type: 'request' }
    ]);

    host.receive({ type: 'request' });
    expect(requests).toBe(1);
  });

  test('should ignore what it does not know', () => {
    const connection = createGuest();

    connection.receive({ type: 'something new' });
    connection.receive({ type: 'peer', attempt: 1, signal: { sdp: 1 } });
    expect(peers[0]?.signals).toEqual([]);
    expect(connection.getState().status).toBe('connecting');
  });
});
