import type { TDesktopDirectConnection } from '@sharkord/shared';
import { z } from 'zod';
import type { TDirectPeer, TOpenDirectPeer } from './direct-peers';

const CONNECT_TIMEOUT_MS = 20_000;
// somebody who changes their mind all the time does not start one after the other
const COOLDOWN_MS = 3_000;
const RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 600_000];
const STABLE_AFTER_MS = 60_000;

const signalSchema = z.union([
  z.object({ type: z.literal('want'), isWanted: z.boolean() }),
  // apps from before 0.0.35-rc.7 ignore it
  z.object({ type: z.literal('request') }),
  z.object({
    type: z.literal('peer'),
    attempt: z.number().int().positive(),
    signal: z.union([
      z.object({
        description: z.object({
          type: z.enum(['offer', 'answer']),
          sdp: z.string().max(32_768)
        })
      }),
      z.object({
        candidate: z.object({
          candidate: z.string().max(1_024),
          sdpMid: z.string().max(64).nullable(),
          sdpMLineIndex: z.number().int().min(0).nullable()
        })
      })
    ])
  })
]);

type TSignal = z.infer<typeof signalSchema>;

type TDirectConnectionOptions = {
  // the guest starts, so that both do not try it at the same time
  isInitiator: boolean;
  openPeer: TOpenDirectPeer;
  getStunServer: () => string | undefined;
  sendSignal: (signal: TSignal) => void;
  setDirect: (peer: TDirectPeer | undefined) => void;
  onMessage: (data: Buffer) => void;
  /** the other person would like to connect directly */
  onRequest: () => void;
  onChange: () => void;
};

/**
 * Looks for a way between two apps once both want it, while they stay connected through
 * the server. They tell each other their addresses encrypted, and not before that.
 */
const createDirectConnection = ({
  isInitiator,
  openPeer,
  getStunServer,
  sendSignal,
  setDirect,
  onMessage,
  onRequest,
  onChange
}: TDirectConnectionOptions) => {
  let isSupported = false;
  let isWanted = false;
  let isOtherWilling = false;
  let status: TDesktopDirectConnection['status'] = 'off';
  let peer: TDirectPeer | undefined;
  let attempt = 0;
  let failures = 0;
  let endedAt = -Infinity;
  let connectedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const end = () => {
    const last = peer;

    clearTimeout(timer);
    peer = undefined;

    if (!last) return;

    endedAt = Date.now();

    // everything on its way goes through the server before the direct way is closed
    if (status === 'active') setDirect(undefined);

    last.close();
  };

  const fail = () => {
    const wasStable =
      status === 'active' && Date.now() - connectedAt >= STABLE_AFTER_MS;

    end();
    status = 'failed';
    failures = wasStable ? 0 : failures;

    if (isInitiator) {
      const delay =
        RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)];

      timer = setTimeout(open, delay);
    }

    failures += 1;
    onChange();
  };

  const open = () => {
    end();

    if (isInitiator) attempt += 1;

    const current = attempt;
    const isCurrent = () => peer === next;
    const next = openPeer({
      isInitiator,
      stunServer: getStunServer(),
      onSignal: (signal) => {
        if (isCurrent()) sendSignal({ type: 'peer', attempt: current, signal });
      },
      onOpen: () => {
        if (!isCurrent()) return;

        clearTimeout(timer);
        status = 'active';
        connectedAt = Date.now();
        setDirect(next);
        onChange();
      },
      onMessage: (data) => {
        if (isCurrent()) onMessage(data);
      },
      onClose: () => {
        if (isCurrent()) fail();
      }
    });

    peer = next;
    status = 'connecting';
    timer = setTimeout(fail, CONNECT_TIMEOUT_MS);
    onChange();
  };

  const update = () => {
    end();
    failures = 0;
    status = 'off';

    if (isWanted && isOtherWilling) {
      status = 'connecting';

      if (isInitiator) {
        const wait = Math.max(0, endedAt + COOLDOWN_MS - Date.now());

        timer = setTimeout(open, wait);
      }
    }

    onChange();
  };

  const receivePeerSignal = (signal: Extract<TSignal, { type: 'peer' }>) => {
    if (!isWanted || !isOtherWilling) return;

    if (!isInitiator && signal.attempt > attempt) {
      attempt = signal.attempt;
      open();
    }

    if (signal.attempt === attempt) peer?.signal(signal.signal);
  };

  return {
    setSupported: () => {
      isSupported = true;

      if (isWanted) sendSignal({ type: 'want', isWanted });
    },
    setWanted: (next: boolean) => {
      if (next === isWanted) return;

      isWanted = next;

      // first of all, so that the other side changes along
      if (isSupported) sendSignal({ type: 'want', isWanted });

      update();
    },
    request: () => {
      if (isSupported && isWanted) sendSignal({ type: 'request' });
    },
    receive: (data: unknown) => {
      const { data: signal } = signalSchema.safeParse(data);

      // something a newer app knows
      if (!signal) return;

      if (signal.type === 'peer') {
        receivePeerSignal(signal);
      } else if (signal.type === 'request') {
        onRequest();
      } else if (signal.isWanted !== isOtherWilling) {
        isOtherWilling = signal.isWanted;
        update();
      }
    },
    getState: (): TDesktopDirectConnection => ({
      isWanted,
      isOtherWilling,
      status
    }),
    close: () => {
      isWanted = false;
      end();
    }
  };
};

export {
  CONNECT_TIMEOUT_MS,
  COOLDOWN_MS,
  createDirectConnection,
  RETRY_DELAYS_MS
};
export type { TSignal };
