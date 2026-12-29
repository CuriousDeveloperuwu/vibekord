import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { currentVoiceChannelIdSelector } from '@/features/server/channels/selectors';
import {
  useCan,
  useChannelCan,
  useIsConnected,
  usePublicServerSettings,
  useServerId
} from '@/features/server/hooks';
import { useOwnUserId } from '@/features/server/users/hooks';
import { store } from '@/features/store';
import {
  setClippingDisabled,
  setStreamerClippingDisabled,
  streamerPreferenceKey,
  useLocalVoicePreferences
} from '@/helpers/local-voice-preferences';
import { uploadFile } from '@/helpers/upload-file';
import { getTRPCClient } from '@/lib/trpc';
import { captureConnectionGuard } from '@/lib/vibekord-connection';
import { ChannelPermission, Permission, getTrpcError } from '@sharkord/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  IconButton,
  type TIconButtonSize
} from '@sharkord/ui';
import { Scissors, X } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
  type SyntheticEvent
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useFullscreenPortalContainer } from '../hooks/use-fullscreen';
import { ClipEditor } from './clip-editor';
import { clipFilename, normalizeClipTitle } from './clip-editor-model';
import {
  startHighlightRecorder,
  supportsHighlights,
  type THighlightRecorder
} from './highlight-recorder';
import type { TReplayRange, TReplaySnapshot } from './webm-replay';

type TProps = {
  videoRef: RefObject<HTMLVideoElement | null>;
  streamerId: number;
  stream: MediaStream | undefined;
  audio: MediaStream | undefined;
  enabled: boolean;
  size: TIconButtonSize;
  className?: string;
  onEditingChange: (editing: boolean) => void;
};
const stopEvent = (event: SyntheticEvent) => event.stopPropagation();

export const HighlightButton = memo(
  ({
    videoRef,
    streamerId,
    stream,
    audio,
    enabled,
    size,
    className,
    onEditingChange
  }: TProps) => {
    const { t } = useTranslation('common');
    const ownId = useOwnUserId();
    const serverId = useServerId();
    const localPrefs = useLocalVoicePreferences();
    const key = streamerPreferenceKey(serverId ?? '', ownId ?? 0, streamerId);
    const streamerDisabled = localPrefs.disabledStreamers.includes(key);
    const bufferingEnabled = !localPrefs.clippingDisabled && !streamerDisabled;
    const failed = useRef(false);
    const container = useFullscreenPortalContainer();
    const channelId = useCurrentVoiceChannelId();
    const connected = useIsConnected();
    const can = useCan();
    const channelCan = useChannelCan(channelId);
    const settings = usePublicServerSettings();
    const recorder = useRef<THighlightRecorder | undefined>(undefined);
    const snapshotRef = useRef<TReplaySnapshot | undefined>(undefined);
    const alive = useRef(false);
    const sendingRef = useRef(false);
    const attemptedSnapshot = useRef(false);
    const [active, setActive] = useState(false);
    const [seconds, setSeconds] = useState(0);
    const [snapshot, setSnapshot] = useState<TReplaySnapshot>();
    const [snapshotVersion, setSnapshotVersion] = useState(0);
    const [open, setOpen] = useState(false);
    const [sending, setSending] = useState(false);
    const supported = supportsHighlights();
    const allowed =
      bufferingEnabled && enabled && connected && !!channelId && !!stream;
    const canShare =
      allowed &&
      !!channelId &&
      can(Permission.UPLOAD_FILES) &&
      can(Permission.SEND_MESSAGES) &&
      channelCan(ChannelPermission.VIEW_CHANNEL) &&
      channelCan(ChannelPermission.SEND_MESSAGES) &&
      !!settings?.storageUploadEnabled &&
      (settings.storageMaxFilesPerMessage ?? 0) > 0;
    const maxUploadBytes = settings?.storageUploadMaxFileSize ?? 0;

    const clearSnapshot = useCallback(() => {
      snapshotRef.current = undefined;
      attemptedSnapshot.current = false;
      if (alive.current) setSnapshot(undefined);
    }, []);

    useEffect(() => {
      alive.current = true;
      setActive(false);
      setSeconds(0);
      failed.current = false;
      clearSnapshot();
      return () => {
        alive.current = false;
        recorder.current?.stop();
        recorder.current = undefined;
        clearSnapshot();
      };
    }, [stream, audio, allowed, channelId, clearSnapshot]);

    const start = useCallback(() => {
      if (
        failed.current ||
        recorder.current ||
        !allowed ||
        !supported ||
        !stream
      )
        return;
      const video = videoRef.current;
      const track = stream.getVideoTracks()[0];
      if (
        !video ||
        video.ownerDocument.hidden ||
        video.srcObject !== stream ||
        !video.videoWidth ||
        !video.videoHeight ||
        video.readyState < 2 ||
        !track ||
        track.muted ||
        track.readyState !== 'live'
      ) {
        return;
      }
      try {
        clearSnapshot();
        setSeconds(0);
        recorder.current = startHighlightRecorder({
          video,
          videoStream: stream,
          audioStream: audio,
          onManyBuffers: () =>
            toast.warning(t('highlightManyBuffers'), {
              id: 'highlight-buffer-performance'
            }),
          onSeconds: (value) => {
            if (alive.current) setSeconds(value);
          },
          onStop: (reason) => {
            recorder.current = undefined;
            if (!alive.current) return;
            setActive(false);
            setSeconds(0);
            clearSnapshot();
            if (reason !== 'stopped') setOpen(false);
            if (reason === 'error') {
              failed.current = true;
              toast.error(t('highlightFailed'));
            }
          }
        });
        setActive(true);
      } catch {
        failed.current = true;
        toast.error(t('highlightFailed'));
      }
    }, [allowed, supported, videoRef, stream, audio, t, clearSnapshot]);

    // A stream may not have a decoded frame yet when the card mounts.
    // Wait for readiness and recover after temporary mute/visibility changes.
    useEffect(() => {
      if (!allowed || !supported) return;
      start();
      const timer = setInterval(start, 1000);
      return () => clearInterval(timer);
    }, [allowed, supported, start]);

    const toggle = useCallback(() => {
      setStreamerClippingDisabled(key, !streamerDisabled);
    }, [key, streamerDisabled]);
    const enableGlobal = useCallback(() => setClippingDisabled(false), []);

    const makeSnapshot = useCallback(() => {
      if (snapshotRef.current || attemptedSnapshot.current || !recorder.current)
        return;
      attemptedSnapshot.current = true;
      try {
        const next = recorder.current.snapshot();
        if (!next || next.durationMs < 1000) {
          attemptedSnapshot.current = false;
          return;
        }
        snapshotRef.current = next;
        setSnapshot(next);
        setSnapshotVersion((version) => version + 1);
      } catch {
        toast.error(t('highlightPreviewFailed'));
      }
    }, [t]);

    useEffect(() => {
      if (open && active && seconds >= 1 && !snapshot) makeSnapshot();
    }, [open, active, seconds, snapshot, makeSnapshot]);

    const editing = open && bufferingEnabled && !!snapshot;
    const emptyMessage = streamerDisabled
      ? 'highlightStreamerDisabled'
      : active
        ? 'highlightNotReady'
        : 'highlightConsent';
    useEffect(() => {
      onEditingChange(editing);
      return () => onEditingChange(false);
    }, [editing, onEditingChange]);

    const changeOpen = useCallback(
      (next: boolean) => {
        setOpen(next);
        if (!next) clearSnapshot();
      },
      [clearSnapshot]
    );
    const close = useCallback(() => changeOpen(false), [changeOpen]);
    const refresh = useCallback(() => {
      clearSnapshot();
      makeSnapshot();
    }, [clearSnapshot, makeSnapshot]);

    const save = useCallback(
      (range: TReplayRange, title: string) => {
        const current = snapshotRef.current;
        if (!current) return;
        const normalizedTitle = normalizeClipTitle(title);
        const clip = current.exportClip(range, normalizedTitle);
        if (!clip) {
          toast.error(t('highlightNotReady'));
          return;
        }
        const url = URL.createObjectURL(clip.blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = clipFilename(normalizedTitle, Date.now());
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      },
      [t]
    );

    const share = useCallback(
      async (range: TReplayRange, title: string) => {
        const current = snapshotRef.current;
        if (!current || !channelId || !canShare || sendingRef.current) return;
        const clipTitle = normalizeClipTitle(title);
        const clip = current.exportClip(range, clipTitle);
        if (!clip) {
          toast.error(t('highlightNotReady'));
          return;
        }
        if (clip.blob.size > maxUploadBytes) {
          toast.error(t('highlightTooLarge'));
          return;
        }
        sendingRef.current = true;
        setSending(true);
        const session = captureConnectionGuard();
        try {
          const trpc = getTRPCClient();
          const upload = await uploadFile(
            new File([clip.blob], clipFilename(clipTitle, Date.now()), {
              type: 'video/webm'
            })
          );
          if (!upload) return;
          // never publish to a different room/server after an async upload.
          if (
            !alive.current ||
            snapshotRef.current !== current ||
            !session() ||
            currentVoiceChannelIdSelector(store.getState()) !== channelId ||
            getTRPCClient() !== trpc
          )
            return;
          // the attachment filename and WebM title carry the clip title. No
          // caption is interpreted as a server command or user-supplied HTML.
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
      },
      [channelId, canShare, maxUploadBytes, t]
    );

    if (!supported && !localPrefs.clippingDisabled) return null;
    return (
      <Dialog
        fullscreen={!localPrefs.clippingDisabled}
        open={open}
        onOpenChange={changeOpen}
      >
        <DialogTrigger asChild>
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
        </DialogTrigger>
        <DialogContent
          fullscreen={!localPrefs.clippingDisabled}
          container={container}
          onClick={stopEvent}
          onMouseDown={stopEvent}
          onMouseMove={stopEvent}
          onMouseUp={stopEvent}
          onDoubleClick={stopEvent}
          onWheel={stopEvent}
          onContextMenu={stopEvent}
        >
          {localPrefs.clippingDisabled ? (
            <div className="space-y-4">
              <DialogTitle>{t('highlightDisabledTitle')}</DialogTitle>
              <DialogDescription>
                {t('highlightDisabledPrompt')}
              </DialogDescription>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={close}>
                  {t('highlightNo')}
                </Button>
                <Button onClick={enableGlobal}>{t('highlightYes')}</Button>
              </div>
            </div>
          ) : (
            <>
              <div className="mx-auto flex w-full max-w-[96rem] shrink-0 items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <DialogTitle>{t('highlightEditor')}</DialogTitle>
                  <DialogDescription>
                    {active
                      ? t('highlightBuffered', { seconds })
                      : t(
                          streamerDisabled
                            ? 'highlightStreamerDisabled'
                            : 'highlightConsent'
                        )}
                  </DialogDescription>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {snapshot && active && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={refresh}
                      disabled={sending}
                    >
                      {t('highlightRefresh')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={toggle}
                    disabled={sending}
                  >
                    {t(
                      streamerDisabled
                        ? 'highlightEnableStreamer'
                        : 'highlightDisableStreamer'
                    )}
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={close}
                    aria-label={t('highlightClose')}
                  >
                    <X className="size-5" />
                  </Button>
                </div>
              </div>
              {snapshot ? (
                <ClipEditor
                  key={snapshotVersion}
                  snapshot={snapshot}
                  onSave={save}
                  onShare={share}
                  canShare={canShare}
                  sending={sending}
                />
              ) : (
                <div className="flex flex-1 items-center justify-center p-8 text-center text-muted-foreground">
                  {t(emptyMessage)}
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    );
  }
);
