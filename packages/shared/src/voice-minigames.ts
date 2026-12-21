export const RPS_MOVES = ['scissors', 'rock', 'paper'] as const;
export type TRpsMove = (typeof RPS_MOVES)[number];

export type TVoiceGameChallenge = {
  id: string;
  from: number;
  to: number;
  remainingMs: number;
};

export type TVoiceGameAction =
  | { type: 'challenge'; targetId: number; move: TRpsMove }
  | { type: 'respond'; id: string; move: TRpsMove }
  | { type: 'cancel'; id: string }
  | { type: 'flip' };

export type TVoiceGameResult =
  | {
      type: 'rps';
      id: string;
      first: { userId: number; move: TRpsMove };
      second: { userId: number; move: TRpsMove };
      winner: number | null;
    }
  | { type: 'coin'; id: string; userId: number; face: 'heads' | 'tails' };

export type TVoiceGameState = {
  type: 'state';
  challenge: TVoiceGameChallenge | null;
  availableUsers: number[];
  cooldownMs: number;
  busy: boolean;
};

export type TVoiceGameEvent = TVoiceGameState | TVoiceGameResult;
