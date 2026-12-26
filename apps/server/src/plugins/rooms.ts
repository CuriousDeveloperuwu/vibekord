import type {
  TPluginRoom,
  TPluginRoomLeaveReason,
  TPluginRoomOptions,
  TPluginRooms
} from '@sharkord/plugin-sdk';
import { getErrorMessage } from '@sharkord/shared';
import { randomUUID } from 'crypto';
import type { ScopedLogger } from './plugin-logger';

const DEFAULT_RECONNECT_MS = 30_000;
const MAX_RECONNECT_MS = 10 * 60_000;

type TRoomsDependencies = {
  logger: ScopedLogger;
  isOnline: (userId: number) => boolean;
  push: (userIds: number[], data: unknown) => void;
};

type TMember = {
  // set while the user is away and may still come back
  removal?: ReturnType<typeof setTimeout>;
};

type TOpenRoom = {
  room: TPluginRoom;
  handleOnline: (userId: number) => void;
  handleOffline: (userId: number) => void;
};

class PluginRooms {
  private readonly rooms = new Map<string, TOpenRoom>();
  private unloaded = false;

  constructor(private readonly deps: TRoomsDependencies) {}

  public readonly api: TPluginRooms = {
    create: (options = {}) => this.create(options),
    get: (roomId) => this.rooms.get(roomId)?.room,
    list: () => Array.from(this.rooms.values(), ({ room }) => room)
  };

  // a failing callback must not keep the others from learning about a member
  private notify = (
    name: string,
    callback: (() => void | Promise<void>) | undefined
  ) => {
    if (!callback) return;

    Promise.resolve()
      .then(callback)
      .catch((error) =>
        this.deps.logger.error(`Room ${name} failed:`, getErrorMessage(error))
      );
  };

  private create = (options: TPluginRoomOptions): TPluginRoom => {
    const {
      id = randomUUID(),
      maxMembers = Infinity,
      reconnectMs = DEFAULT_RECONNECT_MS
    } = options;

    if (this.unloaded) throw new Error('The plugin is no longer active.');

    if (typeof id !== 'string' || !id) {
      throw new Error('A room id must be a non-empty string.');
    }

    if (this.rooms.has(id)) throw new Error(`Room '${id}' already exists.`);

    if (!(maxMembers >= 1)) {
      throw new Error('maxMembers must be at least 1.');
    }

    if (!(reconnectMs >= 0 && reconnectMs <= MAX_RECONNECT_MS)) {
      throw new Error(`reconnectMs must be from 0 to ${MAX_RECONNECT_MS}.`);
    }

    const members = new Map<number, TMember>();

    const remove = (userId: number, reason: TPluginRoomLeaveReason) => {
      const member = members.get(userId);

      if (!member) return;

      clearTimeout(member.removal);
      members.delete(userId);

      this.notify('onLeave', () => options.onLeave?.({ userId, reason }));
    };

    const isOpen = () => this.rooms.get(id)?.room === room;

    const room: TPluginRoom = {
      id,
      members: () =>
        Array.from(members, ([userId, { removal }]) => ({
          userId,
          connected: removal === undefined
        })),
      has: (userId) => members.has(userId),
      join: (userId) => {
        if (!isOpen()) throw new Error(`Room '${id}' is closed.`);
        if (members.has(userId)) return true;
        if (members.size >= maxMembers) return false;
        if (!this.deps.isOnline(userId)) return false;

        members.set(userId, {});

        this.notify('onJoin', () => options.onJoin?.({ userId }));

        return true;
      },
      leave: (userId) => remove(userId, 'left'),
      send: (data, { except = [] } = {}) => {
        if (!isOpen()) return;

        const userIds = room
          .members()
          .filter(
            ({ userId, connected }) => connected && !except.includes(userId)
          )
          .map(({ userId }) => userId);

        this.deps.push(userIds, data);
      },
      close: () => {
        if (!isOpen()) return;

        for (const { removal } of members.values()) clearTimeout(removal);

        members.clear();
        this.rooms.delete(id);
      }
    };

    this.rooms.set(id, {
      room,
      handleOffline: (userId) => {
        const member = members.get(userId);

        if (!member || member.removal !== undefined) return;

        if (reconnectMs === 0) {
          remove(userId, 'disconnected');

          return;
        }

        member.removal = setTimeout(
          () => remove(userId, 'disconnected'),
          reconnectMs
        );

        this.notify('onDisconnect', () => options.onDisconnect?.({ userId }));
      },
      handleOnline: (userId) => {
        const member = members.get(userId);

        if (member?.removal === undefined) return;

        clearTimeout(member.removal);
        member.removal = undefined;

        this.notify('onReconnect', () => options.onReconnect?.({ userId }));
      }
    });

    return room;
  };

  public handleOnline = (userId: number) => {
    for (const room of this.rooms.values()) room.handleOnline(userId);
  };

  public handleOffline = (userId: number) => {
    for (const room of this.rooms.values()) room.handleOffline(userId);
  };

  public unload = () => {
    this.unloaded = true;

    for (const { room } of this.rooms.values()) room.close();
  };
}

// presence belongs to the connection handling, which must not depend on the plugin manager
const activeRooms = new Map<string, PluginRooms>();

const setPluginRooms = (pluginId: string, rooms: PluginRooms) => {
  unloadPluginRooms(pluginId);
  activeRooms.set(pluginId, rooms);
};

const unloadPluginRooms = (pluginId: string) => {
  activeRooms.get(pluginId)?.unload();
  activeRooms.delete(pluginId);
};

const markRoomMemberOnline = (userId: number) => {
  for (const rooms of activeRooms.values()) rooms.handleOnline(userId);
};

const markRoomMemberOffline = (userId: number) => {
  for (const rooms of activeRooms.values()) rooms.handleOffline(userId);
};

export {
  markRoomMemberOffline,
  markRoomMemberOnline,
  PluginRooms,
  setPluginRooms,
  unloadPluginRooms
};
