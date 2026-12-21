import {
  createVibekordOffer,
  Permission,
  type TVoiceGameEvent
} from '@sharkord/shared';
import { describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import { createFakeSocket, initTest } from '../../__tests__/helpers';
import { tdb } from '../../__tests__/setup';
import { rolePermissions } from '../../db/schema';
import { setConnectionNegotiation } from '../../helpers/vibekord-negotiation';
import { VoiceRuntime } from '../../runtimes/voice';

describe('voice minigame routes', () => {
  test('requires negotiation and current voice membership, publishes identical result', async () => {
    const channelId = 2;
    const runtime = new VoiceRuntime(channelId);
    const socket1 = createFakeSocket();
    const socket2 = createFakeSocket();
    const { caller: first } = await initTest(1, undefined, {
      getOwnWs: () => socket1,
      currentVoiceChannelId: channelId
    });
    const { caller: second } = await initTest(2, undefined, {
      getOwnWs: () => socket2,
      currentVoiceChannelId: channelId
    });
    runtime.addUser(1, { micMuted: false, soundMuted: false });
    runtime.addUser(2, { micMuted: false, soundMuted: false });
    try {
      await expect(first.voice.onMinigame({ channelId })).rejects.toThrow(
        'Voice minigame unavailable'
      );
      await expect(
        first.voice.minigameAction({ channelId, action: { type: 'flip' } })
      ).rejects.toThrow('Voice minigame unavailable');
      setConnectionNegotiation(socket1, createVibekordOffer());
      setConnectionNegotiation(socket2, createVibekordOffer());
      await expect(first.voice.onMinigame({ channelId: 3 })).rejects.toThrow(
        'Voice minigame unavailable'
      );
      const received1: TVoiceGameEvent[] = [];
      const received2: TVoiceGameEvent[] = [];
      const sub1 = (await first.voice.onMinigame({ channelId })).subscribe({
        next: (e) => received1.push(e)
      });
      const sub2 = (await second.voice.onMinigame({ channelId })).subscribe({
        next: (e) => received2.push(e)
      });
      try {
        await first.voice.minigameAction({
          channelId,
          action: { type: 'flip' }
        });
        expect(received1.filter((e) => e.type === 'coin')).toHaveLength(1);
        expect(received1.filter((e) => e.type === 'coin')).toEqual(
          received2.filter((e) => e.type === 'coin')
        );
        await expect(
          second.voice.minigameAction({ channelId, action: { type: 'flip' } })
        ).rejects.toThrow('Voice minigame no longer available');
        runtime.removeUser(2);
        await expect(
          second.voice.minigameAction({ channelId, action: { type: 'flip' } })
        ).rejects.toThrow('Voice minigame unavailable');
      } finally {
        sub1.unsubscribe();
        sub2.unsubscribe();
      }
    } finally {
      setConnectionNegotiation(socket1, null);
      setConnectionNegotiation(socket2, null);
      await runtime.destroy();
    }
  });
  test('allows spectators to receive results while enforcing reaction permission', async () => {
    await tdb
      .delete(rolePermissions)
      .where(
        and(
          eq(rolePermissions.roleId, 2),
          eq(rolePermissions.permission, Permission.SEND_VOICE_REACTION)
        )
      );
    const channelId = 2;
    const runtime = new VoiceRuntime(channelId);
    const socket = createFakeSocket();
    const context = {
      currentVoiceChannelId: channelId,
      getOwnWs: () => socket
    };
    const { caller: player } = await initTest(1, undefined, context);
    const { caller: spectator } = await initTest(2, undefined, context);
    runtime.addUser(1, { micMuted: false, soundMuted: false });
    runtime.addUser(2, { micMuted: false, soundMuted: false });
    const results: TVoiceGameEvent[] = [];
    setConnectionNegotiation(socket, createVibekordOffer());
    try {
      const playerEvents = await player.voice.onMinigame({ channelId });
      const spectatorEvents = await spectator.voice.onMinigame({ channelId });
      const playing = playerEvents.subscribe({ next: () => {} });
      const watching = spectatorEvents.subscribe({
        next: (event) => results.push(event)
      });
      try {
        await expect(
          spectator.voice.minigameAction({
            channelId,
            action: { type: 'flip' }
          })
        ).rejects.toThrow('Insufficient permissions');
        await player.voice.minigameAction({
          channelId,
          action: { type: 'flip' }
        });
        expect(results.filter((event) => event.type === 'coin')).toHaveLength(
          1
        );
      } finally {
        playing.unsubscribe();
        watching.unsubscribe();
      }
    } finally {
      setConnectionNegotiation(socket, null);
      await runtime.destroy();
    }
  });

  test('rejects invalid input and requires the caller to be in voice', async () => {
    const { caller } = await initTest();
    const action = { type: 'flip' } as const;
    await expect(
      caller.voice.minigameAction({ channelId: 0, action })
    ).rejects.toThrow('Too small');
    await expect(caller.voice.onMinigame({ channelId: 0 })).rejects.toThrow(
      'Too small'
    );
    await expect(
      caller.voice.minigameAction({ channelId: 2, action })
    ).rejects.toThrow('User is not in a voice channel');
    await expect(caller.voice.onMinigame({ channelId: 2 })).rejects.toThrow(
      'User is not in a voice channel'
    );
  });
});
