import { ServerEvents, UserStatus } from '@sharkord/shared';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { createFakeSocket, getCaller, initTest } from '../../__tests__/helpers';
import { setInvisibility } from '../../helpers/invisibility';
import { eventBus } from '../../plugins/event-bus';
import { pubsub } from '../../utils/pubsub';
import { handleSocketClose } from '../../utils/wss';

const connect = async (userId: number) => {
  const socket = createFakeSocket();
  const connection = await initTest(userId, { socket });

  return { ...connection, socket };
};

const getStatus = async (viewerId: number, userId: number) => {
  const { initialData } = await connect(viewerId);

  return initialData.users.find(({ id }) => id === userId)?.status;
};

describe('users.setInvisible', () => {
  const cleanups: (() => void)[] = [];

  // everything others are told about somebody being here
  const watchPresence = () => {
    const events: [string, number][] = [];
    const subscriptions = [
      pubsub.subscribe(ServerEvents.USER_JOIN).subscribe({
        next: ({ id }) => {
          events.push(['join', id]);
        }
      }),
      pubsub.subscribe(ServerEvents.USER_LEAVE).subscribe({
        next: (id) => {
          events.push(['leave', id]);
        }
      })
    ];

    cleanups.push(() =>
      subscriptions.forEach((subscription) => subscription.unsubscribe())
    );

    return events;
  };

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();

    // outlives the database of a test
    await setInvisibility(2, false);
  });

  test('should look offline to everyone, also to themselves', async () => {
    const { caller } = await connect(2);

    expect(await getStatus(1, 2)).toBe(UserStatus.ONLINE);

    await caller.users.setInvisible({ isInvisible: true });

    expect(await getStatus(1, 2)).toBe(UserStatus.OFFLINE);
    expect(await getStatus(2, 2)).toBe(UserStatus.OFFLINE);
    expect(await getStatus(1, 1)).toBe(UserStatus.ONLINE);
  });

  test('should look like leaving and coming back, once each', async () => {
    const { caller } = await connect(2);
    const emit = spyOn(eventBus, 'emit');
    const events = watchPresence();

    for (const isInvisible of [true, true, false, false]) {
      await caller.users.setInvisible({ isInvisible });
    }

    expect(events).toEqual([
      ['leave', 2],
      ['join', 2]
    ]);
    expect(emit.mock.calls.map(([name]) => name)).toEqual([
      'user:left',
      'user:joined'
    ]);
    expect(await getStatus(1, 2)).toBe(UserStatus.ONLINE);
  });

  test('should stay on and announce neither the next visit nor its end', async () => {
    const { caller, socket: firstVisit } = await connect(2);

    await caller.users.setInvisible({ isInvisible: true });

    const emit = spyOn(eventBus, 'emit');
    const events = watchPresence();

    await handleSocketClose(firstVisit);

    const { socket: secondVisit, initialData } = await connect(2);
    const own = initialData.users.find(({ id }) => id === 2);

    await handleSocketClose(secondVisit);

    expect(own?.status).toBe(UserStatus.OFFLINE);
    expect(events).toEqual([]);
    expect(emit).not.toHaveBeenCalled();
  });

  test('should not tell others that they are typing', async () => {
    await connect(1);

    const { caller: typing } = await connect(2);
    const typers: number[] = [];

    const subscription = pubsub
      .subscribeFor(1, ServerEvents.MESSAGE_TYPING)
      .subscribe({
        next: ({ userId }) => {
          typers.push(userId);
        }
      });

    cleanups.push(() => subscription.unsubscribe());

    await typing.messages.signalTyping({ channelId: 1 });
    expect(typers).toEqual([2]);

    await typing.users.setInvisible({ isInvisible: true });
    await typing.messages.signalTyping({ channelId: 1 });
    expect(typers).toEqual([2]);
  });

  test('should reject an invalid value and somebody who has not joined', async () => {
    const { caller } = await connect(2);
    const { caller: stranger } = await getCaller(2);

    await expect(
      caller.users.setInvisible({ isInvisible: 'yes' as unknown as boolean })
    ).rejects.toThrow('expected boolean');
    await expect(
      stranger.users.setInvisible({ isInvisible: true })
    ).rejects.toThrow();
  });
});
