import { useOwnVoiceState } from '@/features/server/voice/hooks';
import { getTRPCClient } from '@/lib/trpc';
import { getTrpcError } from '@sharkord/shared';
import { Button, Popover, PopoverContent, PopoverTrigger } from '@sharkord/ui';
import { useState } from 'react';
import { toast } from 'sonner';
import { useFullscreenPortalContainer } from './hooks/use-fullscreen';

type TProps = { onOpenChange: (open: boolean) => void; disabled: boolean };

// External OBS is intentional for the first native engine proof of concept.
// A later desktop helper will obtain this same scoped token over IPC.
const NativeSharePopover = ({ onOpenChange, disabled }: TProps) => {
  const [credentials, setCredentials] = useState<{
    token: string;
    expiresAt: number;
  }>();
  const [busy, setBusy] = useState(false);
  const { sharingScreen, nativeScreenShare } = useOwnVoiceState();
  const container = useFullscreenPortalContainer();
  const endpoint = `${window.location.origin}/whip/native`;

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
          OBS encodes the screen; Vibekord forwards it as your normal screen
          share. No plugin or extra participant. Keep OBS open for this first
          version.
        </p>
        {nativeScreenShare ? (
          <p className="text-sm">OBS is sharing your screen.</p>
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
