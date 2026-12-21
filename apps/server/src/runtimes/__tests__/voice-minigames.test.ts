import type {
  TVoiceGameEvent,
  TVoiceGameResult,
  TVoiceGameState
} from '@sharkord/shared';
import { describe, expect, test } from 'bun:test';
import { VoiceMinigames } from '../voice-minigames';

const fixture = () => {
  let now = 0;
  let members = [1, 2, 3, 4];
  const game = new VoiceMinigames(
    () => members,
    () => now,
    () => 'tails'
  );
  const events = new Map<number, TVoiceGameEvent[]>();
  const subscribe = (id: number, canPlay = true) => {
    const received: TVoiceGameEvent[] = [];
    events.set(id, received);
    return game.subscribe(id, (event) => received.push(event), canPlay);
  };
  subscribe(1);
  subscribe(2);
  subscribe(3, false);
  // 4 is a legacy client, not subscribed.
  const state = (id: number) =>
    events
      .get(id)!
      .filter((e): e is TVoiceGameState => e.type === 'state')
      .at(-1)!;
  const results = (id: number) =>
    events.get(id)!.filter((e): e is TVoiceGameResult => e.type !== 'state');
  const tick = (ms: number) => {
    now += ms;
  };
  const leave = (id: number) => {
    members = members.filter((member) => member !== id);
    game.leave(id);
  };
  return { game, state, results, tick, leave, subscribe, events };
};

describe('voice minigames', () => {
  test('private challenge, server determines winner, same result even for spectators without play permission', () => {
    const f = fixture();
    try {
      expect(
        f.game.act(1, { type: 'challenge', targetId: 2, move: 'rock' })
      ).toBe(true);
      const c = f.state(2).challenge!;
      expect(c.remainingMs).toBe(30000);
      expect(Object.keys(c).sort()).toEqual([
        'from',
        'id',
        'remainingMs',
        'to'
      ]);
      expect(f.state(3).challenge).toBeNull();
      expect(f.game.act(3, { type: 'respond', id: c.id, move: 'paper' })).toBe(
        false
      );
      expect(f.game.act(1, { type: 'respond', id: c.id, move: 'paper' })).toBe(
        false
      );
      expect(f.game.act(2, { type: 'respond', id: c.id, move: 'paper' })).toBe(
        true
      );
      const result = f.results(1)[0];
      if (!result) throw new Error('Missing RPS result');
      expect(result).toEqual({
        type: 'rps',
        id: c.id,
        first: { userId: 1, move: 'rock' },
        second: { userId: 2, move: 'paper' },
        winner: 2
      });
      expect(f.results(2)).toEqual([result]);
      expect(f.results(3)).toEqual([result]);
      expect(f.game.act(2, { type: 'respond', id: c.id, move: 'paper' })).toBe(
        false
      );
    } finally {
      f.game.destroy();
    }
  });

  test('rejects self, unavailable peers and concurrent challenge; only either challenge participant may cancel', () => {
    const f = fixture();
    try {
      for (const targetId of [1, 3, 4, 999])
        expect(
          f.game.act(1, { type: 'challenge', targetId, move: 'paper' })
        ).toBe(false);
      expect(
        f.game.act(1, { type: 'challenge', targetId: 2, move: 'paper' })
      ).toBe(true);
      const id = f.state(1).challenge!.id;
      expect(
        f.game.act(2, { type: 'challenge', targetId: 1, move: 'rock' })
      ).toBe(false);
      expect(f.game.act(3, { type: 'cancel', id })).toBe(false);
      expect(f.game.act(2, { type: 'cancel', id })).toBe(true);
      expect(f.game.act(1, { type: 'cancel', id })).toBe(false);
      expect(f.state(2).challenge).toBeNull();
      expect(f.results(2)).toEqual([]);
    } finally {
      f.game.destroy();
    }
  });

  test('late answer and leaving the room invalidate challenges', () => {
    const f = fixture();
    try {
      expect(
        f.game.act(1, { type: 'challenge', targetId: 2, move: 'scissors' })
      ).toBe(true);
      const id = f.state(1).challenge!.id;
      f.tick(30000);
      expect(f.game.act(2, { type: 'respond', id, move: 'rock' })).toBe(false);
      expect(f.state(1).challenge).toBeNull();
      expect(
        f.game.act(1, { type: 'challenge', targetId: 2, move: 'scissors' })
      ).toBe(true);
      f.leave(2);
      expect(f.state(1).challenge).toBeNull();
      expect(f.game.act(2, { type: 'flip' })).toBe(false);
      expect(f.results(1)).toEqual([]);
    } finally {
      f.game.destroy();
    }
  });

  test('coin outcome shared; exact 30/15 second replacements, not cumulative', () => {
    const f = fixture();
    try {
      expect(f.game.act(1, { type: 'flip' })).toBe(true);
      expect(f.state(1).cooldownMs).toBe(30000);
      expect(f.state(2).cooldownMs).toBe(15000);
      expect(f.state(3).cooldownMs).toBe(15000);
      const result = f.results(1)[0]!;
      expect(result.type === 'coin' && result.face).toBe('tails');
      expect(f.results(2)).toEqual([result]);
      expect(f.results(3)).toEqual([result]);
      f.tick(14999);
      expect(f.game.act(2, { type: 'flip' })).toBe(false);
      f.tick(1);
      expect(f.game.act(1, { type: 'flip' })).toBe(false);
      expect(f.game.act(2, { type: 'flip' })).toBe(true);
      expect(f.state(2).cooldownMs).toBe(30000);
      expect(f.state(1).cooldownMs).toBe(15000);
      f.tick(15000);
      expect(f.game.act(1, { type: 'flip' })).toBe(true);
    } finally {
      f.game.destroy();
    }
  });

  test('draw and scissors victory are computed by the server', () => {
    const f = fixture();
    try {
      for (const [move, winner] of [
        ['scissors', null],
        ['paper', 1],
        ['rock', 2]
      ] as const) {
        expect(
          f.game.act(1, { type: 'challenge', targetId: 2, move: 'scissors' })
        ).toBe(true);
        expect(
          f.game.act(2, { type: 'respond', id: f.state(2).challenge!.id, move })
        ).toBe(true);
        const result = f.results(1).at(-1)!;
        expect(result.type === 'rps' && result.winner).toBe(winner);
        f.tick(1000);
      }
    } finally {
      f.game.destroy();
    }
  });
});
