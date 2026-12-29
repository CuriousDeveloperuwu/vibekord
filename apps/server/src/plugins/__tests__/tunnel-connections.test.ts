import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import {
  addTunnelConnection,
  consumeTunnelTicket,
  createTunnelTicket,
  endTunnelLogin,
  isTunnelLoginActive,
  markTunnelLoginOffline,
  markTunnelLoginOnline,
  MAX_CONNECTIONS_PER_USER,
  RECONNECT_MS,
  removeTunnelConnection,
  TICKET_LIFETIME_MS
} from '../tunnel-connections';

const details = {
  userId: 1,
  token: 'login-a',
  pluginId: 'plugin',
  tunnelId: 'tunnel'
};

describe('tunnel connections', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('should outlast a short interruption, but not a long one', () => {
    const socket = {};
    const reasons: string[] = [];

    markTunnelLoginOnline(socket, details.token);
    addTunnelConnection({
      ...details,
      close: (reason) => reasons.push(reason)
    });

    markTunnelLoginOffline(socket);
    jest.advanceTimersByTime(RECONNECT_MS - 1);

    // the same login on a new socket
    const next = {};

    markTunnelLoginOnline(next, details.token);
    jest.advanceTimersByTime(RECONNECT_MS * 2);
    expect(reasons).toEqual([]);

    markTunnelLoginOffline(next);
    jest.advanceTimersByTime(RECONNECT_MS);
    expect(reasons).toEqual(['Signed out']);
    expect(isTunnelLoginActive(details.token)).toBe(false);
  });

  test('should end at once with the login, and only that one', () => {
    const first = {};
    const second = {};
    const ended: string[] = [];
    const remaining = {
      ...details,
      token: 'login-b',
      close: () => ended.push('b')
    };

    markTunnelLoginOnline(first, 'login-a');
    markTunnelLoginOnline(second, 'login-b');
    addTunnelConnection({ ...details, close: () => ended.push('a') });
    addTunnelConnection(remaining);

    const ticket = createTunnelTicket(details)!;

    endTunnelLogin(first);

    expect(ended).toEqual(['a']);
    expect(consumeTunnelTicket(ticket, details.token)).toBeUndefined();

    endTunnelLogin(second);
    expect(ended).toEqual(['a', 'b']);
  });

  test('should accept a ticket once, in time and from its own login', () => {
    const valid = createTunnelTicket(details)!;

    expect(consumeTunnelTicket(valid, details.token)).toMatchObject(details);
    expect(consumeTunnelTicket(valid, details.token)).toBeUndefined();

    const foreign = createTunnelTicket(details)!;

    expect(consumeTunnelTicket(foreign, 'login-b')).toBeUndefined();
    expect(consumeTunnelTicket(foreign, details.token)).toBeUndefined();

    const expired = createTunnelTicket(details)!;

    jest.setSystemTime(Date.now() + TICKET_LIFETIME_MS);
    expect(consumeTunnelTicket(expired, details.token)).toBeUndefined();
  });

  test('should limit the connections of one user', () => {
    const connections = Array.from(
      { length: MAX_CONNECTIONS_PER_USER },
      () => ({
        ...details,
        close: () => {}
      })
    );

    for (const connection of connections) {
      expect(addTunnelConnection(connection)).toBe(true);
    }

    expect(addTunnelConnection({ ...details, close: () => {} })).toBe(false);
    expect(
      addTunnelConnection({ ...details, userId: 2, close: () => {} })
    ).toBe(true);

    for (const connection of connections) removeTunnelConnection(connection);

    endTunnelLogin({});
  });
});
