import { currentVoiceChannelIdSelector } from '@/features/server/channels/selectors';
import { useOwnVoiceState } from '@/features/server/voice/hooks';
import { store } from '@/features/store';
import { getDesktopApi } from '@/helpers/desktop-api';
import { getTRPCClient } from '@/lib/trpc';
import {
  supportsVibekord,
  useVibekordConnection
} from '@/lib/vibekord-connection';
import { getTrpcError, hasVibekordCapability } from '@sharkord/shared';
import { Button, Popover, PopoverContent, PopoverTrigger } from '@sharkord/ui';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useFullscreenPortalContainer } from './hooks/use-fullscreen';

type TProps = { onOpenChange: (open: boolean) => void; disabled: boolean };

const NegotiatedNativeSharePopover = ({ onOpenChange, disabled }: TProps) => {
  const { t, i18n } = useTranslation('common');
  const urlId = useId();
  const tokenId = useId();
  const [credentials, setCredentials] = useState<{
    token: string;
    expiresAt: number;
  }>();
  const [busy, setBusy] = useState(false);
  const [expiredAt, setExpiredAt] = useState<number>();
  const expired = !!credentials && expiredAt === credentials.expiresAt;
  const { sharingScreen, nativeScreenShare } = useOwnVoiceState();
  const container = useFullscreenPortalContainer();
  const endpoint = `${window.location.origin}/whip/native`;
  const desktop = getDesktopApi();

  // Display the actual server-issued expiry, not a fresh five-minute promise
  // each time the popover is opened. A token can also be consumed earlier.
  useEffect(() => {
    if (!credentials) return;

    const timer = setTimeout(
      () => setExpiredAt(credentials.expiresAt),
      Math.max(0, credentials.expiresAt - Date.now())
    );

    return () => clearTimeout(timer);
  }, [credentials]);

  const generate = async () => {
    if (!supportsVibekord('native-whip-v1')) return;
    setBusy(true);
    try {
      setCredentials(await getTRPCClient().voice.createNativeShare.mutate());
    } catch (error) {
      toast.error(getTrpcError(error, t('obsShare.createFailed')));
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
      toast.error(getTrpcError(error, t('obsShare.stopFailed')));
    } finally {
      setBusy(false);
    }
  };
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t('copied'));
    } catch {
      toast.error(t('obsShare.copyFailed'));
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
          title={t('obsShare.title')}
        >
          OBS / WHIP
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="center"
        container={container}
        className="w-80 space-y-3"
        aria-label={t('obsShare.title')}
      >
        <h4 className="font-medium text-sm">{t('obsShare.title')}</h4>
        <div role="status" className={busy ? 'text-xs' : 'sr-only'}>
          {busy ? t('obsShare.working') : null}
        </div>
        {nativeScreenShare ? (
          <p className="text-sm" role="status">
            {t('obsShare.active')}
          </p>
        ) : (
          <>
            <label htmlFor={urlId} className="block text-xs">
              {t('obsShare.serverUrl')}
            </label>
            <div className="flex gap-2">
              <input
                id={urlId}
                className="min-w-0 flex-1 border rounded bg-background px-2 text-xs"
                readOnly
                value={endpoint}
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button
                variant="outline"
                size="sm"
                aria-label={t('obsShare.copyUrl')}
                onClick={() => void copy(endpoint)}
              >
                {t('obsShare.copy')}
              </Button>
            </div>
            {credentials && (
              <>
                <label htmlFor={tokenId} className="block text-xs">
                  {t('obsShare.token')}
                </label>
                <div className="flex gap-2">
                  <input
                    id={tokenId}
                    className="min-w-0 flex-1 border rounded bg-background px-2 text-xs"
                    type="password"
                    readOnly
                    value={expired ? '' : credentials.token}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={t('obsShare.copyToken')}
                    disabled={expired || busy}
                    onClick={() => {
                      if (Date.now() >= credentials.expiresAt) {
                        setExpiredAt(credentials.expiresAt);
                        return;
                      }
                      void copy(credentials.token);
                    }}
                  >
                    {t('obsShare.copy')}
                  </Button>
                </div>
                <p className="text-xs" role="status">
                  {expired
                    ? t('obsShare.tokenExpired')
                    : t('obsShare.tokenExpiry', {
                        time: new Intl.DateTimeFormat(i18n.resolvedLanguage, {
                          hour: 'numeric',
                          minute: '2-digit',
                          second: '2-digit'
                        }).format(credentials.expiresAt)
                      })}
                </p>
                {!expired && (
                  <p className="text-xs text-muted-foreground">
                    {t('obsShare.instructions')}
                  </p>
                )}
              </>
            )}
            <Button
              className="h-auto min-h-8 w-full whitespace-normal py-1.5"
              size="sm"
              disabled={disabled || sharingScreen || busy}
              onClick={() => void generate()}
            >
              {credentials ? t('obsShare.regenerate') : t('obsShare.prepare')}
            </Button>
          </>
        )}
        {(nativeScreenShare || credentials) && (
          <Button
            className="h-auto min-h-8 w-full whitespace-normal py-1.5"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void stop()}
          >
            {nativeScreenShare ? t('obsShare.stop') : t('obsShare.cancel')}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
};

const NativeSharePopover = (props: TProps) => {
  const negotiation = useVibekordConnection();
  return hasVibekordCapability(negotiation, 'native-whip-v1') ? (
    <NegotiatedNativeSharePopover {...props} />
  ) : null;
};

export { NativeSharePopover };
