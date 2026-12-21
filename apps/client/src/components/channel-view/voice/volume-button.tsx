import {
  useVolume,
  useVolumeControl,
  type TVolumeKey
} from '@/components/voice-provider/volume-control-context';
import { MAX_STREAM_VOLUME } from '@/helpers/stream-volume';
import {
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Slider,
  type TIconButtonSize
} from '@sharkord/ui';
import { Volume2, VolumeX } from 'lucide-react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { memo, useCallback, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useFullscreenPortalContainer } from './hooks/use-fullscreen';

type TVolumeButtonProps = {
  volumeKey: TVolumeKey;
  className?: string;
  size?: TIconButtonSize;
  portalContainer?: HTMLElement;
};

const VolumeButton = memo(
  ({
    volumeKey,
    className,
    size = 'default',
    portalContainer
  }: TVolumeButtonProps) => {
    const { setVolume, toggleMute } = useVolumeControl();
    const fullscreenContainer = useFullscreenPortalContainer();
    const volume = useVolume(volumeKey);
    const isMuted = volume === 0;

    const handleVolumeChange = useCallback(
      (values: number[]) => {
        setVolume(volumeKey, values[0] || 0);
      },
      [volumeKey, setVolume]
    );

    const handleToggleMute = useCallback(() => {
      toggleMute(volumeKey);
    }, [volumeKey, toggleMute]);

    const stopPropagation = useCallback((event: ReactMouseEvent) => {
      event.stopPropagation();
    }, []);

    return (
      <Popover>
        <PopoverTrigger asChild>
          <IconButton
            variant={isMuted ? 'destructive' : 'ghost'}
            icon={isMuted ? VolumeX : Volume2}
            title={isMuted ? 'Unmute' : 'Volume'}
            size={size}
            className={className}
          />
        </PopoverTrigger>
        <PopoverContent
          align="center"
          side="top"
          className="w-48 p-3"
          onClick={stopPropagation}
          container={fullscreenContainer ?? portalContainer}
        >
          <div className="flex items-center gap-2">
            <IconButton
              variant="ghost"
              icon={isMuted ? VolumeX : Volume2}
              onClick={handleToggleMute}
              title={isMuted ? 'Unmute' : 'Mute'}
              size="sm"
            />
            <Slider
              value={[volume]}
              onValueChange={handleVolumeChange}
              min={0}
              max={MAX_STREAM_VOLUME}
              step={1}
              className="flex-1 cursor-pointer"
            />
            <span className="text-xs text-muted-foreground w-8 text-right">
              {volume}%
            </span>
          </div>
        </PopoverContent>
      </Popover>
    );
  }
);

VolumeButton.displayName = 'VolumeButton';

type TStreamVolumeSliderProps = Pick<TVolumeButtonProps, 'volumeKey' | 'size'>;

// The stream card owns this inline row. Keep pointer/keyboard events away
// from card zoom, drag, fullscreen and context-menu handlers.
const stop = (event: SyntheticEvent) => event.stopPropagation();
const StreamVolumeSlider = memo(
  ({ volumeKey, size = 'sm' }: TStreamVolumeSliderProps) => {
    const { t } = useTranslation('common');
    const { setVolume, toggleMute } = useVolumeControl();
    const volume = useVolume(volumeKey);
    const muted = volume === 0;
    const label = t(muted ? 'streamUnmute' : 'streamMute');
    return (
      <div
        data-stream-volume
        className="flex w-full min-w-0 items-center gap-1 border-t border-white/15 px-1 py-1 text-white"
        onClick={stop}
        onDoubleClick={stop}
        onMouseDown={stop}
        onMouseMove={stop}
        onMouseUp={stop}
        onPointerDown={stop}
        onPointerUp={stop}
        onWheel={stop}
        onContextMenu={stop}
      >
        <div className="flex w-9 shrink-0 justify-center">
          <IconButton
            variant="ghost"
            icon={muted ? VolumeX : Volume2}
            size={size}
            title={label}
            aria-label={label}
            onClick={() => toggleMute(volumeKey)}
          />
        </div>
        <input
          type="range"
          aria-label={t('streamVolume')}
          min={0}
          max={MAX_STREAM_VOLUME}
          step={1}
          value={volume}
          onChange={(event) =>
            setVolume(volumeKey, event.currentTarget.valueAsNumber)
          }
          className="min-w-0 flex-1 cursor-pointer accent-primary"
        />
        <span className="w-9 shrink-0 text-right text-xs tabular-nums">
          {volume}%
        </span>
      </div>
    );
  }
);
StreamVolumeSlider.displayName = 'StreamVolumeSlider';

export { StreamVolumeSlider, VolumeButton };
