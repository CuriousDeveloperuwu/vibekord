import type { TPluginAccessPolicy } from '@sharkord/shared';

/** one message a client of this plugin sent */
export type TPluginClientMessage<TData = unknown> = {
  /** the signed-in user. verified by the host, unlike anything in `data` */
  userId: number;
  /** straight from the client, so check it before using it */
  data: TData;
};

export type TPluginClients<TData = unknown> = {
  /**
   * Receives what the plugin's own UI sends with `createSendMessage`, the way
   * back for `ctx.push`. Nothing is answered, a message is at most 4 KB and it is
   * not written to the activity log. A plugin has one handler. Messages are
   * handed over as they arrive, without waiting for the previous one.
   */
  onMessage: (
    handler: (message: TPluginClientMessage<TData>) => void | Promise<void>,
    policy?: TPluginAccessPolicy
  ) => () => void;
};

/** `disconnected` once `reconnectMs` is over, `left` for `room.leave` */
export type TPluginRoomLeaveReason = 'left' | 'disconnected';

export type TPluginRoomMember = {
  userId: number;
  /** false while the host still waits for the user to come back */
  connected: boolean;
};

export type TPluginRoomOptions = {
  /** unique within this plugin. a random one by default */
  id?: string;
  maxMembers?: number;
  /**
   * How long a member may be offline before being removed. 30 seconds by
   * default, at most ten minutes, 0 removes at once. Offline means the last
   * connection of the user is gone.
   */
  reconnectMs?: number;
  onJoin?: (event: { userId: number }) => void | Promise<void>;
  onLeave?: (event: {
    userId: number;
    reason: TPluginRoomLeaveReason;
  }) => void | Promise<void>;
  onDisconnect?: (event: { userId: number }) => void | Promise<void>;
  onReconnect?: (event: { userId: number }) => void | Promise<void>;
};

export type TPluginRoom<TData = unknown> = {
  readonly id: string;
  members: () => TPluginRoomMember[];
  has: (userId: number) => boolean;
  /** false when the room is full or the user is offline. */
  join: (userId: number) => boolean;
  leave: (userId: number) => void;
  /**
   * Pushes to every connected member, all their connections included. They get it
   * through `usePush` like any other push, so name the room in `data` when a user
   * can be in several.
   */
  send: (data: TData, options?: { except?: number[] }) => void;
  /** removes the room without calling `onLeave`. */
  close: () => void;
};

/** groups of users in memory. they end when the plugin unloads. */
export type TPluginRooms<TData = unknown> = {
  create: (options?: TPluginRoomOptions) => TPluginRoom<TData>;
  get: (roomId: string) => TPluginRoom<TData> | undefined;
  list: () => TPluginRoom<TData>[];
};

export type TPluginWorkerOptions = {
  /** 256 by default, from 128 to 2048. counts the whole process, about 50 of it bun. */
  memoryLimitMb?: number;
  /** the limit of one run. 30 seconds by default, at most ten minutes. */
  timeoutMs?: number;
  /**
   * How long the process stays after its last run. 60 seconds by default, from one
   * second to ten minutes. It holds its memory for that long.
   */
  idleMs?: number;
};

export type TPluginWorkerRunOptions = {
  /** replaces the limit of the worker for this run. */
  timeoutMs?: number;
  signal?: AbortSignal;
};

export type TPluginWorker<TInput = unknown, TResult = unknown> = {
  /** queued behind earlier runs of this worker. rejects when a limit is hit. */
  run: (input: TInput, options?: TPluginWorkerRunOptions) => Promise<TResult>;
  /**
   * Gets the process ready and starts `idleMs` over, so the next `run` does not
   * wait for the file to load. Queued like a run, does not call the function of
   * the file.
   */
  start: () => Promise<void>;
  /** ends the process and rejects whatever is still running or queued. */
  stop: () => void;
};

export type TPluginWorkers = {
  /**
   * Runs the default export of a file in a process of its own, so a long
   * calculation blocks nobody. `file` is relative to the plugin, for example
   * `server/pathfinder.js`. Input and result are copied. At most four workers.
   *
   * A run above a limit ends the process, and so does `idleMs` without work. The
   * next run starts a new one by itself, so keep no state in the file.
   *
   * This guards against runaway code, it is not a sandbox: the file can still
   * reach the disk and the network.
   */
  create: <TInput = unknown, TResult = unknown>(
    file: string,
    options?: TPluginWorkerOptions
  ) => TPluginWorker<TInput, TResult>;
};
