import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { currentVoiceChannelIdSelector } from '@/features/server/channels/selectors';
import {
  useCan,
  useChannelCan,
  useIsConnected,
  usePublicServerSettings
} from '@/features/server/hooks';
import { store } from '@/features/store';
import { uploadFile } from '@/helpers/upload-file';
import { getTRPCClient } from '@/lib/trpc';
import { captureConnectionGuard } from '@/lib/vibekord-connection';
import { ChannelPermission, Permission, getTrpcError } from '@sharkord/shared';
import {
  Button,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  type TIconButtonSize
} from '@sharkord/ui';
import { Scissors } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type RefObject,
  type SyntheticEvent
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useFullscreenPortalContainer } from '../hooks/use-fullscreen';
import {
  startHighlightRecorder,
  supportsHighlights,
  type THighlightRecorder
} from './highlight-recorder';

type TProps = {
  videoRef: RefObject<HTMLVideoElement | null>;
  stream: MediaStream | undefined;
  audio: MediaStream | undefined;
  enabled: boolean;
  size: TIconButtonSize;
  className?: string;
};
type TPreview = { blob: Blob; url: string; seconds: number };
const stopEvent = (event: SyntheticEvent) => event.stopPropagation();

export const HighlightButton = memo(
  ({ videoRef, stream, audio, enabled, size, className }: TProps) => {
    const { t } = useTranslation('common');
    const container = useFullscreenPortalContainer();
    const channelId = useCurrentVoiceChannelId();
    const connected = useIsConnected();
    const can = useCan();
    const channelCan = useChannelCan(channelId);
    const settings = usePublicServerSettings();
    const recorder = useRef<THighlightRecorder | undefined>(undefined);
    const previewRef = useRef<TPreview | undefined>(undefined);
    const alive = useRef(false);
    const sendingRef = useRef(false);
    const [active, setActive] = useState(false);
    const [seconds, setSeconds] = useState(0);
    const [endAgo, setEndAgo] = useState(0);
    const [length, setLength] = useState(30);
    const [preview, setPreview] = useState<TPreview>();
    const [sending, setSending] = useState(false);
    const supported = supportsHighlights();
    const allowed = enabled && connected && !!channelId && !!stream;
    const canShare =
      !!channelId &&
      can(Permission.UPLOAD_FILES) &&
      can(Permission.SEND_MESSAGES) &&
      channelCan(ChannelPermission.VIEW_CHANNEL) &&
      channelCan(ChannelPermission.SEND_MESSAGES) &&
      !!settings?.storageUploadEnabled &&
      (settings.storageMaxFilesPerMessage ?? 0) > 0 &&
      (!preview ||
        preview.blob.size <= (settings?.storageUploadMaxFileSize ?? 0));

    const clearPreview = useCallback(() => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current.url);
      previewRef.current = undefined;
      if (alive.current) setPreview(undefined);
    }, []);

    useEffect(() => {
      alive.current = true;
      setActive(false);
      setSeconds(0);
      setEndAgo(0);
      setPreview(undefined);
      return () => {
        alive.current = false;
        recorder.current?.stop();
        recorder.current = undefined;
        clearPreview();
      };
    }, [stream, audio, allowed, channelId, clearPreview]);

    const toggle = useCallback(() => {
      if (recorder.current) {
        recorder.current.stop();
        return;
      }
      if (!allowed || !supported || !videoRef.current || !stream) return;
      try {
        clearPreview();
        setSeconds(0);
        setEndAgo(0);
        recorder.current = startHighlightRecorder({
          video: videoRef.current,
          videoStream: stream,
          audioStream: audio,
          onSeconds: (value) => {
            if (alive.current) setSeconds(value);
          },
          onStop: (reason) => {
            recorder.current = undefined;
            if (!alive.current) return;
            setActive(false);
            setSeconds(0);
            if (reason === 'error') toast.error(t('highlightFailed'));
          }
        });
        setActive(true);
      } catch {
        toast.error(t('highlightFailed'));
      }
    }, [allowed, supported, videoRef, stream, audio, t, clearPreview]);

    const changeEnd = useCallback(
      (event: ChangeEvent<HTMLInputElement>) =>
        setEndAgo(event.currentTarget.valueAsNumber),
      []
    );
    const changeLength = useCallback(
      (event: ChangeEvent<HTMLInputElement>) =>
        setLength(event.currentTarget.valueAsNumber),
      []
    );
    const makePreview = useCallback(() => {
      const clip = recorder.current?.clip(
        Math.min(endAgo, Math.max(0, seconds - 1)),
        length
      );
      if (!clip) {
        toast.error(t('highlightNotReady'));
        return;
      }
      clearPreview();
      const next = {
        blob: clip.blob,
        url: URL.createObjectURL(clip.blob),
        seconds: clip.durationMs / 1000
      };
      previewRef.current = next;
      setPreview(next);
    }, [endAgo, length, seconds, t, clearPreview]);

    const save = useCallback(() => {
      const current = previewRef.current;
      if (!current) return;
      const link = document.createElement('a');
      link.href = current.url;
      link.download = `Vibekord-highlight-${Date.now()}.webm`;
      document.body.append(link);
      link.click();
      link.remove();
    }, []);

    const share = useCallback(async () => {
      const current = previewRef.current;
      if (!current || !channelId || !canShare || sendingRef.current) return;
      sendingRef.current = true;
      setSending(true);
      const session = captureConnectionGuard();
      try {
        const trpc = getTRPCClient();
        const upload = await uploadFile(
          new File([current.blob], `Vibekord-highlight-${Date.now()}.webm`, {
            type: 'video/webm'
          })
        );
        if (!upload) return;
        // Never publish a clip to a different room/server after an async upload.
        if (
          !alive.current ||
          previewRef.current !== current ||
          !session() ||
          currentVoiceChannelIdSelector(store.getState()) !== channelId ||
          getTRPCClient() !== trpc
        )
          return;
        await trpc.messages.send.mutate({
          channelId,
          content: '',
          files: [upload.id]
        });
        toast.success(t('highlightShared'));
      } catch (error) {
        toast.error(getTrpcError(error, t('highlightShareFailed')));
      } finally {
        sendingRef.current = false;
        if (alive.current) setSending(false);
      }
    }, [channelId, canShare, t]);

    if (!supported) return null;
    return (
      <Popover>
        <PopoverTrigger asChild>
          <IconButton
            icon={Scissors}
            size={size}
            className={className}
            variant={active ? 'primary' : 'ghost'}
            title={t('highlightClips')}
            aria-label={t('highlightClips')}
            onMouseDown={stopEvent}
            onClick={stopEvent}
            onDoubleClick={stopEvent}
          />
        </PopoverTrigger>
        <PopoverContent
          container={container}
          side="top"
          className="w-80 space-y-3"
          onClick={stopEvent}
          onMouseDown={stopEvent}
          onMouseMove={stopEvent}
          onMouseUp={stopEvent}
          onDoubleClick={stopEvent}
          onWheel={stopEvent}
          onContextMenu={stopEvent}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-sm">{t('highlightClips')}</span>
            <Button size="sm" onClick={toggle} disabled={!allowed && !active}>
              {active ? t('highlightStop') : t('highlightEnable')}
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">
            {active
              ? t('highlightBuffered', { seconds })
              : t('highlightConsent')}
          </p>
          {active && (
            <>
              <label className="block text-sm">
                {t('highlightEndAgo', {
                  seconds: Math.min(endAgo, Math.max(0, seconds - 1))
                })}
                <input
                  type="range"
                  className="w-full accent-primary"
                  min={0}
                  max={Math.max(0, seconds - 1)}
                  value={Math.min(endAgo, Math.max(0, seconds - 1))}
                  onChange={changeEnd}
                />
              </label>
              <label className="block text-sm">
                {t('highlightLength', { seconds: length })}
                <input
                  type="range"
                  className="w-full accent-primary"
                  min={1}
                  max={30}
                  value={length}
                  onChange={changeLength}
                />
              </label>
              <Button
                size="sm"
                onClick={makePreview}
                disabled={seconds < 1 || sending}
              >
                {t('highlightPreview')}
              </Button>
            </>
          )}
          {preview && (
            <>
              <video
                className="w-full rounded bg-black"
                src={preview.url}
                controls
                playsInline
                preload="metadata"
              />
              <p className="text-muted-foreground text-xs">
                {t('highlightActualLength', {
                  seconds: preview.seconds.toFixed(1)
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={save}>
                  {t('highlightSave')}
                </Button>
                <Button
                  size="sm"
                  disabled={!canShare || sending}
                  onClick={share}
                >
                  {t('highlightShare')}
                </Button>
              </div>
            </>
          )}
        </PopoverContent>
      </Popover>
    );
  }
);
