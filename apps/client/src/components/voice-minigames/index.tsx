import { useFullscreenPortalContainer } from '@/components/channel-view/voice/hooks/use-fullscreen';
import { UserAvatar } from '@/components/user-avatar';
import { useVoicePopoutContainer } from '@/components/voice-popout/use-voice-popout-container';
import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { useOwnUserId, useUserById } from '@/features/server/users/hooks';
import { useLocalVoicePreferences } from '@/helpers/local-voice-preferences';
import { getTRPCClient } from '@/lib/trpc';
import { useVibekordConnection } from '@/lib/vibekord-connection';
import {
  hasVibekordCapability,
  RPS_MOVES,
  type TRpsMove,
  type TVoiceGameAction,
  type TVoiceGameResult,
  type TVoiceGameState
} from '@sharkord/shared';
import { Button, ContextMenuItem, usePortalContainer } from '@sharkord/ui';
import { Coins, X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import paper from './assets/papier.webp';
import scissors from './assets/schere.webp';
import rock from './assets/stein.webp';
import './minigames.css';

const images: Record<TRpsMove, string> = { scissors, rock, paper };
const COIN_SPIN_MS = 1500;
const RESULT_DURATION_MS = 3000;
type TState = TVoiceGameState & { receivedAt: number };
type TGames = {
  state: TState | null;
  channelId: number | undefined;
  result?: TVoiceGameResult;
  closeResult: (id: string) => void;
  pending: boolean;
  send: (action: TVoiceGameAction) => Promise<void>;
};
const GamesContext = createContext<TGames | null>(null);
const useGames = () => useContext(GamesContext);

const useSeconds = (ms: number, receivedAt: number) => {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    setNow(performance.now());
    if (!ms) return;
    const timer = setInterval(() => {
      const current = performance.now();
      setNow(current);
      if (current >= receivedAt + ms) clearInterval(timer);
    }, 200);
    return () => clearInterval(timer);
  }, [ms, receivedAt]);
  return Math.max(0, Math.ceil((ms - Math.max(0, now - receivedAt)) / 1000));
};

const Player = ({
  userId,
  move,
  won,
  draw
}: {
  userId: number;
  move: TRpsMove;
  won: boolean;
  draw: boolean;
}) => {
  const { t } = useTranslation('common');
  const user = useUserById(userId);
  return (
    <div className={`vk-game-player ${!won && !draw ? 'vk-game-loser' : ''}`}>
      <UserAvatar
        userId={userId}
        className="vk-game-avatar"
        showStatusBadge={false}
        showUserPopover={false}
      />
      <strong className="truncate max-w-full">
        {user?.name ?? t('voiceGames.player')}
      </strong>
      <img
        src={images[move]}
        alt={t(`voiceGames.${move}`)}
        className="vk-game-hand"
      />
      <span>{t(`voiceGames.${move}`)}</span>
      <strong className="vk-game-outcome">
        {t(
          draw
            ? 'voiceGames.draw'
            : won
              ? 'voiceGames.winner'
              : 'voiceGames.loser'
        )}
      </strong>
    </div>
  );
};

const ResultOverlay = ({
  result,
  close
}: {
  result: TVoiceGameResult;
  close: (id: string) => void;
}) => {
  const { t } = useTranslation('common');
  const winner = useUserById(result.type === 'rps' ? result.winner : null);
  const flipper = useUserById(result.type === 'coin' ? result.userId : null);
  const [revealed, setRevealed] = useState(
    () =>
      result.type === 'rps' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const dismiss = useCallback(() => close(result.id), [close, result.id]);
  useEffect(() => {
    if (result.type !== 'coin') return;
    const reveal = setTimeout(() => setRevealed(true), COIN_SPIN_MS);
    return () => clearTimeout(reveal);
  }, [result.type]);
  const portalContainer = usePortalContainer();
  const doc = portalContainer?.ownerDocument ?? document;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    doc.addEventListener('keydown', onKey);
    return () => {
      doc.removeEventListener('keydown', onKey);
    };
  }, [doc, dismiss]);

  const first =
    result.type === 'rps' && result.winner === result.second.userId
      ? result.second
      : result.type === 'rps'
        ? result.first
        : null;
  const second =
    result.type === 'rps' && result.winner === result.second.userId
      ? result.first
      : result.type === 'rps'
        ? result.second
        : null;

  return (
    <div
      className="vk-game-overlay"
      role="dialog"
      style={{ '--vk-coin-duration': `${COIN_SPIN_MS}ms` } as CSSProperties}
      aria-label={t(
        result.type === 'rps' ? 'voiceGames.rps' : 'voiceGames.coinflip'
      )}
    >
      <Button
        variant="ghost"
        size="icon"
        className="vk-game-close"
        onClick={dismiss}
        aria-label={t('voiceGames.close')}
      >
        <X />
      </Button>
      <div className="vk-game-stage">
        <div className="vk-game-label">
          {t(result.type === 'rps' ? 'voiceGames.rps' : 'voiceGames.coinflip')}
        </div>
        {result.type === 'rps' && first && second ? (
          <>
            <h2>
              {result.winner === null
                ? t('voiceGames.draw')
                : t('voiceGames.wins', {
                    name: winner?.name ?? t('voiceGames.player')
                  })}
            </h2>
            <div className="vk-game-fighters">
              <Player
                {...first}
                won={result.winner === first.userId}
                draw={result.winner === null}
              />
              <span className="vk-game-vs">VS</span>
              <Player
                {...second}
                won={result.winner === second.userId}
                draw={result.winner === null}
              />
            </div>
          </>
        ) : (
          result.type === 'coin' && (
            <>
              <p className="vk-game-label">
                {t('voiceGames.flips', {
                  name: flipper?.name ?? t('voiceGames.player')
                })}
              </p>
              <div className="vk-coin-scene">
                <div className="vk-coin-throw">
                  <div
                    className="vk-coin"
                    style={
                      {
                        '--spin-end':
                          result.face === 'heads' ? '2160deg' : '2340deg'
                      } as CSSProperties
                    }
                  >
                    <div className="vk-coin-face">
                      <strong>H</strong>
                      <span>{t('voiceGames.heads')}</span>
                    </div>
                    <div className="vk-coin-face vk-coin-back">
                      <strong>T</strong>
                      <span>{t('voiceGames.tails')}</span>
                    </div>
                  </div>
                </div>
              </div>
              <h2 className={revealed ? '' : 'invisible'}>
                {t(`voiceGames.${result.face}`)}
              </h2>
            </>
          )
        )}
      </div>
    </div>
  );
};

const ChallengeNotice = () => {
  const { t } = useTranslation('common');
  const ownId = useOwnUserId();
  const games = useGames();
  const c = games?.state?.challenge;
  const incoming = c?.to === ownId;
  const other = useUserById(c ? (incoming ? c.from : c.to) : null);
  const seconds = useSeconds(
    c?.remainingMs ?? 0,
    games?.state?.receivedAt ?? 0
  );
  if (!c || !games || !seconds) return null;
  return (
    <aside className="vk-game-notice" role="status">
      <div className="flex items-center justify-between gap-2">
        <strong>{t('voiceGames.rps')}</strong>
        <span className="tabular-nums text-muted-foreground">{seconds}s</span>
      </div>
      <p className="text-sm">
        {t(incoming ? 'voiceGames.incoming' : 'voiceGames.waiting', {
          name: other?.name ?? t('voiceGames.player')
        })}
      </p>
      {incoming ? (
        <div className="flex gap-2">
          {RPS_MOVES.map((move) => (
            <Button
              key={move}
              variant="outline"
              className="flex-1 h-auto flex-col gap-1 py-2"
              disabled={games.pending}
              onClick={() =>
                void games.send({ type: 'respond', id: c.id, move })
              }
            >
              <img className="size-10 grayscale" src={images[move]} alt="" />
              {t(`voiceGames.${move}`)}
            </Button>
          ))}
        </div>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={games.pending}
          onClick={() => void games.send({ type: 'cancel', id: c.id })}
        >
          {t('voiceGames.cancel')}
        </Button>
      )}
    </aside>
  );
};

export const VoiceMinigamesProvider = ({
  connected,
  children
}: {
  connected: boolean;
  children: ReactNode;
}) => {
  const { t } = useTranslation('common');
  const currentChannelId = useCurrentVoiceChannelId();
  const ownId = useOwnUserId();
  const { hideVoiceGames } = useLocalVoicePreferences();
  const hiddenRef = useRef(hideVoiceGames);
  hiddenRef.current = hideVoiceGames;
  const declinedChallenge = useRef<string | undefined>(undefined);
  const negotiated = useVibekordConnection();
  const channelId =
    connected && hasVibekordCapability(negotiated, 'voice-minigames-v1')
      ? (currentChannelId ?? undefined)
      : undefined;
  const fullscreen = useFullscreenPortalContainer();
  const popoutContainer = useVoicePopoutContainer();
  const [state, setState] = useState<(TState & { channelId: number }) | null>(
    null
  );
  const [pending, setPending] = useState(false);
  const [results, setResults] = useState<{
    channelId: number;
    items: TVoiceGameResult[];
  } | null>(null);
  const generation = useRef(0);
  const pendingRef = useRef(false);

  useEffect(() => {
    const ownGeneration = ++generation.current;
    pendingRef.current = false;
    setPending(false);
    setState(null);
    setResults(null);
    declinedChallenge.current = undefined;
    if (channelId === undefined) return;
    const trpc = getTRPCClient();
    const sub = trpc.voice.onMinigame.subscribe(
      { channelId },
      {
        onData: (event) => {
          if (generation.current !== ownGeneration) return;
          if (event.type === 'state')
            setState({ ...event, receivedAt: performance.now(), channelId });
          else if (!hiddenRef.current)
            setResults((previous) => {
              const items =
                previous?.channelId === channelId ? previous.items : [];
              return items.some((r) => r.id === event.id)
                ? previous
                : {
                    channelId,
                    items: items.length >= 8 ? items : [...items, event]
                  };
            });
        },
        onError: () => {
          if (generation.current === ownGeneration) {
            setState(null);
            setResults(null);
          }
        }
      }
    );
    return () => {
      generation.current = ownGeneration + 1;
      sub.unsubscribe();
    };
  }, [channelId]);
  const send = useCallback(
    async (action: TVoiceGameAction, silent = false) => {
      if (pendingRef.current || channelId === undefined) return;
      const ownGeneration = generation.current;
      pendingRef.current = true;
      setPending(true);
      try {
        const trpc = getTRPCClient();
        await trpc.voice.minigameAction.mutate({
          channelId,
          action
        });
      } catch {
        if (!silent && generation.current === ownGeneration)
          toast.error(t('voiceGames.unavailable'));
      } finally {
        if (generation.current === ownGeneration) {
          pendingRef.current = false;
          setPending(false);
        }
      }
    },
    [channelId, t]
  );
  const closeResult = useCallback(
    (id: string) =>
      setResults((previous) =>
        previous?.items[0]?.id === id
          ? { ...previous, items: previous.items.slice(1) }
          : previous
      ),
    []
  );
  const currentState = state?.channelId === channelId ? state : null;
  useEffect(() => {
    if (!hideVoiceGames) {
      declinedChallenge.current = undefined;
      return;
    }
    setResults(null);
  }, [hideVoiceGames]);

  const incoming = currentState?.challenge;
  useEffect(() => {
    if (
      !hideVoiceGames ||
      !incoming ||
      incoming.to !== ownId ||
      pending ||
      declinedChallenge.current === incoming.id
    )
      return;
    declinedChallenge.current = incoming.id;
    send({ type: 'cancel', id: incoming.id }, true);
  }, [hideVoiceGames, incoming, ownId, pending, send]);
  const result =
    !hideVoiceGames && results && results.channelId === channelId
      ? results.items[0]
      : undefined;
  const resultId = result?.id;
  // Own the result deadline here: switching tiles, tabs or fullscreen must
  // not restart it. Even results in a currently hidden grid expire.
  useEffect(() => {
    if (!resultId) return;
    const timer = setTimeout(() => closeResult(resultId), RESULT_DURATION_MS);
    return () => clearTimeout(timer);
  }, [closeResult, resultId]);

  return (
    <GamesContext.Provider
      value={{
        state: hideVoiceGames ? null : currentState,
        channelId,
        result,
        closeResult,
        pending,
        send
      }}
    >
      {children}
      {!hideVoiceGames &&
        channelId !== undefined &&
        createPortal(
          <ChallengeNotice />,
          popoutContainer ?? fullscreen ?? document.body
        )}
    </GamesContext.Provider>
  );
};

// Render only inside the actual, currently viewed voice room's grid. The
// sidebar, chat, voice controls and any other channel stay interactive.
export const VoiceGameResult = ({ channelId }: { channelId: number }) => {
  const games = useGames();
  if (!games || games.channelId !== channelId || !games.result) return null;
  return (
    <ResultOverlay
      key={games.result.id}
      result={games.result}
      close={games.closeResult}
    />
  );
};

export const RpsMenu = ({ userId }: { userId: number }) => {
  const { t } = useTranslation('common');
  const ownId = useOwnUserId();
  const games = useGames();
  if (
    !games?.state ||
    ownId === userId ||
    !games.state.availableUsers.includes(userId) ||
    ownId == null ||
    !games.state.availableUsers.includes(ownId)
  )
    return null;
  const disabled = games.state.busy || games.pending;
  return (
    <div className="flex gap-1 border-t border-border pt-2 mt-3">
      {RPS_MOVES.map((move) => (
        <ContextMenuItem
          key={move}
          disabled={disabled}
          className="flex-1 justify-center flex-col gap-1 px-1 text-xs"
          onSelect={() =>
            void games.send({ type: 'challenge', targetId: userId, move })
          }
        >
          <img src={images[move]} alt="" className="size-9 grayscale" />
          {t(`voiceGames.${move}`)}
        </ContextMenuItem>
      ))}
    </div>
  );
};

export const CoinflipButton = () => {
  const { t } = useTranslation('common');
  const games = useGames();
  const ownId = useOwnUserId();
  const seconds = useSeconds(
    games?.state?.cooldownMs ?? 0,
    games?.state?.receivedAt ?? 0
  );
  if (
    !games?.state ||
    ownId == null ||
    !games.state.availableUsers.includes(ownId)
  )
    return null;
  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-8 relative"
      disabled={!!seconds || games.pending}
      aria-label={t('voiceGames.coinflip')}
      title={
        seconds
          ? `${t('voiceGames.coinflip')} · ${seconds}s`
          : t('voiceGames.coinflip')
      }
      onClick={() => void games.send({ type: 'flip' })}
    >
      <Coins className="size-4" />
      {!!seconds && (
        <span className="absolute -bottom-1 right-0 text-[9px] tabular-nums bg-card px-0.5">
          {seconds}s
        </span>
      )}
    </Button>
  );
};
