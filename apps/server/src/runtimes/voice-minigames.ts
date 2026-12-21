import type {
  TRpsMove,
  TVoiceGameAction,
  TVoiceGameEvent,
  TVoiceGameResult
} from '@sharkord/shared';
import { randomInt, randomUUID } from 'node:crypto';

type TListener = (event: TVoiceGameEvent) => void;

type TChallenge = {
  id: string;
  from: number;
  to: number;
  move: TRpsMove;
  expires: number;
};

const beats: Record<TRpsMove, TRpsMove> = {
  scissors: 'paper',
  rock: 'scissors',
  paper: 'rock'
};

// One instance per VoiceRuntime. All commands are synchronous after the route's
// permission checks; expiry, cancellation and answers cannot race each other.
class VoiceMinigames {
  private listeners = new Map<number, Map<TListener, boolean>>();
  private cooldowns = new Map<number, number>();
  private roomCooldownUntil = 0;
  private nextChallengeAt = -Infinity;
  private challenge: TChallenge | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private disposed = false;

  constructor(
    private readonly members: () => number[],
    private readonly now = () => performance.now(),
    private readonly flip = () =>
      randomInt(2) === 0 ? ('heads' as const) : ('tails' as const)
  ) {}

  private available = () =>
    this.members().filter((id) =>
      [...(this.listeners.get(id)?.values() ?? [])].some(Boolean)
    );

  private send(userId: number, event: TVoiceGameEvent) {
    if (!this.members().includes(userId)) return;
    this.listeners
      .get(userId)
      ?.forEach((_canPlay, listener) => listener(event));
  }

  private publishState() {
    const now = this.now();
    for (const [id, until] of this.cooldowns)
      if (until <= now) this.cooldowns.delete(id);

    const availableUsers = this.available();
    for (const id of this.members()) {
      const c = this.challenge;
      this.send(id, {
        type: 'state',
        availableUsers,
        cooldownMs: Math.max(
          0,
          Math.max(this.roomCooldownUntil, this.cooldowns.get(id) ?? 0) - now
        ),
        busy: !!c,
        // Never send the initiator's move before an answer, even to spectators.
        challenge:
          c && (c.from === id || c.to === id)
            ? {
                id: c.id,
                from: c.from,
                to: c.to,
                remainingMs: Math.max(0, c.expires - now)
              }
            : null
      });
    }
  }

  private broadcast(result: TVoiceGameResult) {
    for (const id of this.members()) this.send(id, result);
  }

  private clearChallenge() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.challenge = null;
  }

  private expire() {
    if (this.challenge && this.challenge.expires <= this.now()) {
      this.clearChallenge();
      this.publishState();
    }
  }

  subscribe(userId: number, listener: TListener, canPlay = true): () => void {
    if (this.disposed || !this.members().includes(userId)) return () => {};
    const listeners =
      this.listeners.get(userId) ?? new Map<TListener, boolean>();
    listeners.set(listener, canPlay);
    this.listeners.set(userId, listeners);
    this.expire();
    this.publishState();
    return () => {
      listeners.delete(listener);
      if (this.listeners.get(userId) !== listeners) return;
      if (!listeners.size) this.listeners.delete(userId);
      if (!this.available().includes(userId)) this.cancelFor(userId);
      this.publishState();
    };
  }

  private cancelFor(userId: number) {
    if (this.challenge?.to === userId || this.challenge?.from === userId)
      this.clearChallenge();
  }

  leave(userId: number) {
    this.listeners.delete(userId);
    this.cancelFor(userId);
    // Keep the unexpired cooldown so leave/rejoin cannot reset it.
    this.publishState();
  }

  destroy() {
    this.disposed = true;
    this.clearChallenge();
    this.listeners.clear();
    this.cooldowns.clear();
  }

  act(userId: number, action: TVoiceGameAction): boolean {
    if (this.disposed || !this.available().includes(userId)) return false;
    this.expire();
    const now = this.now();

    if (action.type === 'flip') {
      if (
        Math.max(this.roomCooldownUntil, this.cooldowns.get(userId) ?? 0) > now
      )
        return false;
      this.roomCooldownUntil = now + 15_000;
      for (const id of this.members())
        this.cooldowns.set(id, now + (id === userId ? 30_000 : 15_000));
      this.publishState();
      this.broadcast({
        type: 'coin',
        id: randomUUID(),
        userId,
        face: this.flip()
      });
      return true;
    }

    if (action.type === 'challenge') {
      if (
        this.challenge ||
        now < this.nextChallengeAt ||
        action.targetId === userId ||
        !this.available().includes(action.targetId)
      )
        return false;
      this.nextChallengeAt = now + 1000;
      this.challenge = {
        id: randomUUID(),
        from: userId,
        to: action.targetId,
        move: action.move,
        expires: now + 30_000
      };
      this.timer = setTimeout(() => {
        this.clearChallenge();
        this.publishState();
      }, 30_000);
      this.timer.unref?.();
      this.publishState();
      return true;
    }

    const c = this.challenge;
    if (!c || action.id !== c.id) return false;
    if (action.type === 'cancel') {
      if (userId !== c.from && userId !== c.to) return false;
      this.clearChallenge();
      this.publishState();
      return true;
    }

    if (userId !== c.to || !this.available().includes(c.from)) return false;
    this.clearChallenge();
    this.publishState();
    this.broadcast({
      type: 'rps',
      id: c.id,
      first: { userId: c.from, move: c.move },
      second: { userId: c.to, move: action.move },
      winner:
        c.move === action.move
          ? null
          : beats[c.move] === action.move
            ? c.from
            : c.to
    });
    return true;
  }
}

export { VoiceMinigames };
