import { useStreamVisibility } from '@/components/channel-view/voice/hooks/use-stream-visibility';
import { PausedStreamOverlay } from '@/components/channel-view/voice/paused-stream-overlay';
import { cn } from '@/lib/utils';
import type { TPausableStreamKind } from '@sharkord/shared';
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode
} from 'react';

type TPopoutTileProps = {
  id: string;
  remoteId: number;
  name: string;
  stream?: MediaStream;
  kind: TPausableStreamKind;
  isRemote: boolean;
  isFocused: boolean;
  isSpeaking?: boolean;
  fallback?: ReactNode;
  onToggleFocus: (id: string) => void;
};

const PopoutTile = memo(
  ({
    id,
    remoteId,
    name,
    stream,
    kind,
    isRemote,
    isFocused,
    isSpeaking = false,
    fallback,
    onToggleFocus
  }: TPopoutTileProps) => {
    const videoRef = useRef<HTMLVideoElement>(null);

    useEffect(() => {
      if (videoRef.current) videoRef.current.srcObject = stream ?? null;
    }, [stream]);

    useStreamVisibility(videoRef, remoteId, kind, isRemote && !!stream);

    const handleClick = useCallback(
      () => onToggleFocus(id),
      [id, onToggleFocus]
    );
    const handleKeyDown = useCallback(
      (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.target !== event.currentTarget) return;
        if (event.key !== 'Enter' && event.key !== ' ') return;

        event.preventDefault();
        onToggleFocus(id);
      },
      [id, onToggleFocus]
    );

    return (
      <div
        role="button"
        tabIndex={0}
        aria-pressed={isFocused}
        data-testid="voice-popout-tile"
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        className={cn(
          'relative flex min-h-0 min-w-0 cursor-pointer items-center justify-center overflow-hidden rounded border bg-card',
          stream && 'bg-black',
          isSpeaking ? 'border-green-500' : 'border-border'
        )}
      >
        {stream ? (
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="absolute inset-0 size-full object-contain"
          />
        ) : (
          fallback
        )}
        {isRemote && stream && (
          <PausedStreamOverlay streamId={remoteId} kind={kind} />
        )}
        <span className="pointer-events-none absolute bottom-1 left-1 max-w-[calc(100%-0.5rem)] truncate rounded bg-black/70 px-1.5 py-0.5 text-xs text-white">
          {name}
        </span>
      </div>
    );
  }
);

export { PopoutTile };
