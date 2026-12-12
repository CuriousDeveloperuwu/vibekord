import { currentVoiceChannelIdSelector } from '@/features/server/channels/selectors';
import { useOwnVoiceState } from '@/features/server/voice/hooks';
import { store } from '@/features/store';
import { getDesktopApi } from '@/helpers/desktop-api';
import { getTRPCClient } from '@/lib/trpc';
import {
  getTrpcError,
  isNativeCaptureBitrate,
  isNativeCaptureCodec,
  isNativeCaptureProfile,
  NATIVE_CAPTURE_MAX_BITRATE,
  NATIVE_CAPTURE_MIN_BITRATE,
  NATIVE_CAPTURE_PROFILES,
  type TNativeCaptureCodec,
  type TNativeCaptureProfile
} from '@sharkord/shared';
import { Button, Popover, PopoverContent, PopoverTrigger } from '@sharkord/ui';
import { useState } from 'react';
import { toast } from 'sonner';
import { useFullscreenPortalContainer } from './hooks/use-fullscreen';

type TProps = { onOpenChange: (open: boolean) => void; disabled: boolean };

// Keep the start lock across popover/channel remounts while the portal is open.
let managedStartPending = false;

const NativeSharePopover = ({ onOpenChange, disabled }: TProps) => {
  const [credentials, setCredentials] = useState<{
    token: string;
    expiresAt: number;
  }>();
  const [busy, setBusy] = useState(false);
  const { sharingScreen, nativeScreenShare } = useOwnVoiceState();
  const container = useFullscreenPortalContainer();
  const endpoint = `${window.location.origin}/whip/native`;
  const desktop = getDesktopApi();
  const [profile, setProfile] = useState<TNativeCaptureProfile>('720p60');
  const [codec, setCodec] = useState<TNativeCaptureCodec>('h264');
  const [bitrateInput, setBitrateInput] = useState<string>();
  const [audio, setAudio] = useState('off');
  const [audioApplications, setAudioApplications] = useState<string[]>([]);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const refreshAudioApplications = async () => {
    if (!desktop?.listNativeAudioApplications) return;
    setLoadingAudio(true);
    try {
      const apps = await desktop.listNativeAudioApplications();
      setAudioApplications(apps);
      if (audio.startsWith('app:') && !apps.includes(audio.slice(4)))
        setAudio('off');
    } catch {
      toast.error('Could not list PipeWire audio applications');
    } finally {
      setLoadingAudio(false);
    }
  };
  const preset =
    NATIVE_CAPTURE_PROFILES.find(({ id }) => id === profile) ??
    NATIVE_CAPTURE_PROFILES[0];
  const bitrate = Number(bitrateInput ?? preset.bitrate);
  const validBitrate =
    !desktop?.startNativeCaptureWithBitrate || isNativeCaptureBitrate(bitrate);
  const managed =
    !!desktop?.startNativeCapture &&
    !!desktop.stopNativeCapture &&
    window.location.origin === 'http://127.0.0.1:4991';

  const startManaged = async () => {
    if (!managed || !desktop?.startNativeCapture || managedStartPending) return;
    const channelId = currentVoiceChannelIdSelector(store.getState());
    if (!channelId) return;
    managedStartPending = true;
    setBusy(true);
    const trpc = getTRPCClient();
    let issued = false;
    try {
      const { token } = await trpc.voice.createNativeShare.mutate();
      issued = true;
      if (currentVoiceChannelIdSelector(store.getState()) !== channelId) return;
      if (desktop.startNativeCaptureWithAudio) {
        if (!isNativeCaptureBitrate(bitrate))
          throw new Error('Invalid native capture bitrate');
        await desktop.startNativeCaptureWithAudio(
          token,
          profile,
          codec,
          bitrate,
          audio
        );
      } else if (desktop.startNativeCaptureWithBitrate) {
        if (!isNativeCaptureBitrate(bitrate))
          throw new Error('Invalid native capture bitrate');
        await desktop.startNativeCaptureWithBitrate(
          token,
          profile,
          codec,
          bitrate
        );
      } else if (desktop.startNativeCaptureWithProfile) {
        await desktop.startNativeCaptureWithProfile(token, profile, codec);
      } else {
        await desktop.startNativeCapture(token);
      }
    } catch (error) {
      // Do not revoke a different channel's share after a channel change.
      if (
        issued &&
        currentVoiceChannelIdSelector(store.getState()) === channelId
      ) {
        await trpc.voice.stopNativeShare.mutate().catch(() => undefined);
      }
      toast.error(getTrpcError(error, 'Could not start native OBS capture'));
    } finally {
      managedStartPending = false;
      setBusy(false);
    }
  };

  const generate = async () => {
    setBusy(true);
    try {
      setCredentials(await getTRPCClient().voice.createNativeShare.mutate());
    } catch (error) {
      toast.error(getTrpcError(error, 'Could not create OBS session'));
    } finally {
      setBusy(false);
    }
  };
  const stop = async () => {
    setBusy(true);
    try {
      const channelId = currentVoiceChannelIdSelector(store.getState());
      await desktop?.stopNativeCapture?.();
      if (currentVoiceChannelIdSelector(store.getState()) !== channelId) return;
      await getTRPCClient().voice.stopNativeShare.mutate();
      setCredentials(undefined);
    } catch (error) {
      toast.error(getTrpcError(error, 'Could not stop OBS session'));
    } finally {
      setBusy(false);
    }
  };
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success('Copied');
    } catch {
      toast.error('Clipboard unavailable; select and copy the field manually');
    }
  };
  return (
    <Popover onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={
            nativeScreenShare ? 'bg-blue-500/20 text-blue-500' : undefined
          }
          disabled={disabled && !nativeScreenShare}
          title="OBS native capture (experimental)"
        >
          OBS
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="center"
        container={container}
        className="w-80 space-y-3"
      >
        <h4 className="font-medium text-sm">OBS / WHIP (experimental)</h4>
        <p className="text-xs text-muted-foreground">
          {managed
            ? 'Native OBS engine. Choose a screen or window in the system dialog. No external OBS Studio required.'
            : 'External OBS encodes the screen; Vibekord forwards it as your normal screen share. Keep OBS Studio open.'}
        </p>
        {nativeScreenShare ? (
          <p className="text-sm">OBS is sharing your screen.</p>
        ) : managed ? (
          <>
            {desktop?.startNativeCaptureWithProfile && (
              <>
                <label className="block text-xs" htmlFor="native-profile">
                  Quality preset
                </label>
                <select
                  id="native-profile"
                  className="w-full rounded border bg-background p-2 text-sm"
                  disabled={busy || sharingScreen}
                  value={profile}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    if (isNativeCaptureProfile(value)) {
                      setProfile(value);
                      setBitrateInput(undefined);
                    }
                  }}
                >
                  {NATIVE_CAPTURE_PROFILES.map(
                    ({ id, width, height, fps, bitrate }) => (
                      <option key={id} value={id}>
                        {width}×{height} · {fps} FPS · {bitrate / 1000} Mbps
                      </option>
                    )
                  )}
                </select>
                {desktop.startNativeCaptureWithBitrate && (
                  <>
                    <label className="block text-xs" htmlFor="native-bitrate">
                      Bitrate (kbit/s)
                    </label>
                    <input
                      id="native-bitrate"
                      type="number"
                      min={NATIVE_CAPTURE_MIN_BITRATE}
                      max={NATIVE_CAPTURE_MAX_BITRATE}
                      step={1}
                      className="w-full rounded border bg-background p-2 text-sm"
                      disabled={busy || sharingScreen}
                      value={bitrateInput ?? preset.bitrate}
                      onChange={(event) =>
                        setBitrateInput(event.currentTarget.value)
                      }
                      aria-invalid={!validBitrate}
                    />
                    <p className="text-xs text-muted-foreground">
                      {validBitrate
                        ? `${bitrate / 1000} Mbps · preset default ${preset.bitrate / 1000} Mbps`
                        : 'Enter an integer from 500 to 100000 kbit/s.'}
                    </p>
                  </>
                )}
                {desktop.startNativeCaptureWithAudio && (
                  <>
                    <label className="block text-xs" htmlFor="native-audio">
                      Audio
                    </label>
                    <div className="flex gap-2">
                      <select
                        id="native-audio"
                        className="min-w-0 flex-1 rounded border bg-background p-2 text-sm"
                        disabled={busy || sharingScreen || loadingAudio}
                        value={audio}
                        onChange={(event) =>
                          setAudio(event.currentTarget.value)
                        }
                      >
                        <option value="off">No audio</option>
                        <option value="system">
                          System audio (exclude Vibekord)
                        </option>
                        {audioApplications.map((binary) => (
                          <option key={binary} value={`app:${binary}`}>
                            {binary}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy || sharingScreen || loadingAudio}
                        onClick={() => void refreshAudioApplications()}
                      >
                        {loadingAudio ? 'Loading…' : 'Find apps'}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Start audio playback before finding an application. Only
                      its playback is shared, not your microphone.
                    </p>
                  </>
                )}
                <label className="block text-xs" htmlFor="native-codec">
                  Encoder
                </label>
                <select
                  id="native-codec"
                  className="w-full rounded border bg-background p-2 text-sm"
                  disabled={busy || sharingScreen}
                  value={codec}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    if (isNativeCaptureCodec(value)) setCodec(value);
                  }}
                >
                  <option value="h264">NVENC H.264</option>
                  <option value="av1">NVENC AV1 (experimental)</option>
                </select>
                <p className="text-xs text-muted-foreground">
                  Higher resolutions, frame rates and AV1 are experimental.
                  Unsupported settings fail rather than silently fall back.
                </p>
              </>
            )}
            <Button
              className="w-full"
              size="sm"
              disabled={disabled || sharingScreen || busy || !validBitrate}
              onClick={() => void startManaged()}
            >
              {busy ? 'Starting OBS…' : 'Start OBS screen share'}
            </Button>
          </>
        ) : (
          <>
            <label className="block text-xs">WHIP server URL</label>
            <div className="flex gap-2">
              <input
                aria-label="WHIP server URL"
                className="min-w-0 flex-1 border rounded bg-background px-2 text-xs"
                readOnly
                value={endpoint}
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => void copy(endpoint)}
              >
                Copy
              </Button>
            </div>
            {credentials && (
              <>
                <label className="block text-xs">
                  One-time bearer token (valid for five minutes)
                </label>
                <div className="flex gap-2">
                  <input
                    aria-label="OBS bearer token"
                    className="min-w-0 flex-1 border rounded bg-background px-2 text-xs"
                    type="password"
                    readOnly
                    value={credentials.token}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void copy(credentials.token)}
                  >
                    Copy
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Paste into OBS → Settings → Stream → WHIP. Generate a fresh
                  token before reconnecting. Use H.264 Baseline, one video
                  track, Opus audio, no B-frames.
                </p>
              </>
            )}
            <Button
              className="w-full"
              size="sm"
              disabled={disabled || sharingScreen || busy}
              onClick={() => void generate()}
            >
              {credentials ? 'Generate new token' : 'Prepare OBS screen share'}
            </Button>
          </>
        )}
        {(nativeScreenShare || credentials) && (
          <Button
            className="w-full"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void stop()}
          >
            {nativeScreenShare ? 'Stop OBS screen share' : 'Cancel OBS session'}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
};

export { NativeSharePopover };
