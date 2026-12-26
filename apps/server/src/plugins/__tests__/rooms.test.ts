import { beforeEach, describe, expect, test } from 'bun:test';
import { PluginRooms } from '../rooms';

describe('plugin rooms', () => {
  let online: Set<number>;
  let pushes: { userIds: number[]; data: unknown }[];
  let events: string[];
  let rooms: PluginRooms;

  // callbacks run in a microtask of their own
  const settle = (ms = 5) => Bun.sleep(ms);

  const createRoom = (options = {}) =>
    rooms.api.create({
      id: 'dungeon',
      onJoin: ({ userId }) => void events.push(`join ${userId}`),
      onLeave: ({ userId, reason }) => void events.push(`${reason} ${userId}`),
      onDisconnect: ({ userId }) => void events.push(`away ${userId}`),
      onReconnect: ({ userId }) => void events.push(`back ${userId}`),
      ...options
    });

  beforeEach(() => {
    online = new Set([1, 2, 3]);
    pushes = [];
    events = [];
    rooms = new PluginRooms({
      logger: { log: () => {}, debug: () => {}, error: () => {} },
      isOnline: (userId) => online.has(userId),
      push: (userIds, data) => pushes.push({ userIds, data })
    });
  });

  test('should push to its members only', async () => {
    const room = createRoom();

    room.join(1);
    room.join(2);
    room.send('all');
    room.send('others', { except: [1] });
    room.leave(1);
    room.send('rest');
    await settle();

    expect(pushes).toEqual([
      { userIds: [1, 2], data: 'all' },
      { userIds: [2], data: 'others' },
      { userIds: [2], data: 'rest' }
    ]);
    expect(events).toEqual(['join 1', 'join 2', 'left 1']);
  });

  test('should refuse a full room, offline users and a used id', () => {
    const room = createRoom({ maxMembers: 1 });

    online.delete(3);

    expect(room.join(3)).toBe(false);
    expect(room.join(1)).toBe(true);
    expect(room.join(1)).toBe(true);
    expect(room.join(2)).toBe(false);
    expect(() => createRoom()).toThrow('already exists');
  });

  test('should keep the place of a member who comes back', async () => {
    const room = createRoom({ reconnectMs: 60 });

    room.join(1);
    rooms.handleOffline(1);
    room.send('missed');
    expect(room.members()).toEqual([{ userId: 1, connected: false }]);

    rooms.handleOnline(1);
    // a second tab is not another return
    rooms.handleOnline(1);
    await settle(90);

    expect(room.members()).toEqual([{ userId: 1, connected: true }]);
    expect(pushes).toEqual([{ userIds: [], data: 'missed' }]);
    expect(events).toEqual(['join 1', 'away 1', 'back 1']);
  });

  test('should remove a member who stays away', async () => {
    const room = createRoom({ reconnectMs: 20 });

    room.join(1);
    rooms.handleOffline(1);
    await settle(50);

    expect(room.has(1)).toBe(false);
    expect(events).toEqual(['join 1', 'away 1', 'disconnected 1']);
  });

  test('should end with the plugin', async () => {
    const room = createRoom({ reconnectMs: 20 });

    room.join(1);
    rooms.handleOffline(1);
    rooms.unload();
    await settle(50);

    expect(events).not.toContain('disconnected 1');
    expect(rooms.api.list()).toEqual([]);
    expect(() => room.join(2)).toThrow('closed');
    expect(() => createRoom({ id: 'new' })).toThrow('no longer active');
  });
});
