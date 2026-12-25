import { Dialog } from '@/components/dialogs/dialogs';
import { MicrophoneDiagnostics } from '@/components/microphone-diagnostics';
import { useVoiceStats } from '@/components/voice-provider/stats-context';
import { openDialog } from '@/features/dialogs/actions';
import { voiceMicDspStatus } from '@/helpers/audio-worklet/microphone-dsp-status';
import { formatBigNumber } from '@/helpers/format-big-number';
import {
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger
} from '@sharkord/ui';
import { filesize } from 'filesize';
import { ArrowDown, ArrowUp, Mic, Sigma, Stethoscope } from 'lucide-react';
import { memo, useCallback, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { formatRate } from './helpers';
import { NativeShareStatsSection } from './native-share-stats';
import { StatsEmpty, StatsRow, StatsSection } from './parts';
import { ScreenShareStatsSection } from './screen-share-stats';

type TStatsPopoverProps = {
  children: React.ReactNode;
};

const StatsContent = memo(() => {
  const { t } = useTranslation('sidebar');
  const {
    producer,
    consumer,
    screenShare,
    totalBytesSent,
    totalBytesReceived,
    currentBitrateSent,
    currentBitrateReceived
  } = useVoiceStats();
  const micDspStatus = useSyncExternalStore(
    voiceMicDspStatus.subscribe,
    voiceMicDspStatus.getSnapshot,
    voiceMicDspStatus.getSnapshot
  );

  const handleOpenDiagnostics = useCallback(() => {
    openDialog(Dialog.VOICE_DEBUG);
  }, []);

  return (
    <div className="w-80">
      <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-2">
        <h3 className="text-sm font-semibold">{t('transportStats')}</h3>
        <IconButton
          variant="ghost"
          size="sm"
          icon={Stethoscope}
          title={t('voiceDiagnostics')}
          aria-label={t('voiceDiagnostics')}
          onClick={handleOpenDiagnostics}
        />
      </div>
      <div className="space-y-3 p-3">
        <div className="grid grid-cols-2 gap-2">
          <StatsSection title={t('outgoing')} icon={ArrowUp}>
            {producer ? (
              <>
                <StatsRow
                  label={t('rate')}
                  value={formatRate(currentBitrateSent)}
                />
                <StatsRow
                  label={t('packets')}
                  value={formatBigNumber(producer.packetsSent)}
                />
                <StatsRow
                  label={t('rtt')}
                  value={`${producer.rtt.toFixed(1)} ms`}
                />
              </>
            ) : (
              <StatsEmpty>{t('noData')}</StatsEmpty>
            )}
          </StatsSection>
          <StatsSection title={t('incoming')} icon={ArrowDown}>
            {consumer ? (
              <>
                <StatsRow
                  label={t('rate')}
                  value={formatRate(currentBitrateReceived)}
                />
                <StatsRow
                  label={t('packets')}
                  value={formatBigNumber(consumer.packetsReceived)}
                />
                <StatsRow
                  label={t('rtt')}
                  value={`${consumer.rtt.toFixed(1)} ms`}
                />
                {consumer.packetsLost > 0 && (
                  <StatsRow
                    label={t('packetsLostInterval')}
                    value={formatBigNumber(consumer.packetsLost)}
                    tone="bad"
                  />
                )}
              </>
            ) : (
              <StatsEmpty>{t('noRemoteStreams')}</StatsEmpty>
            )}
          </StatsSection>
        </div>
        {micDspStatus.phase !== 'idle' && (
          <StatsSection title={t('microphone')} icon={Mic}>
            <div className="px-2">
              <MicrophoneDiagnostics status={micDspStatus} />
            </div>
          </StatsSection>
        )}
        {screenShare && <ScreenShareStatsSection screenShare={screenShare} />}
        <NativeShareStatsSection />
        <StatsSection title={t('sessionTotals')} icon={Sigma}>
          <StatsRow label={t('outgoing')} value={filesize(totalBytesSent)} />
          <StatsRow
            label={t('incoming')}
            value={filesize(totalBytesReceived)}
          />
        </StatsSection>
      </div>
    </div>
  );
});

export const StatsPopover = memo(({ children }: TStatsPopoverProps) => (
  <Popover>
    <PopoverTrigger asChild>{children}</PopoverTrigger>
    <PopoverContent side="top" align="start" className="w-auto p-0">
      <StatsContent />
    </PopoverContent>
  </Popover>
));
