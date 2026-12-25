import { useNativeCaptureStats } from '@/components/voice-provider/hooks/use-native-capture-stats';
import { MonitorUp } from 'lucide-react';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatRate } from './helpers';
import { StatsRow, StatsSection } from './parts';

const NativeShareStatsSection = memo(() => {
  const { t } = useTranslation('sidebar');
  const stats = useNativeCaptureStats();

  if (!stats) return null;

  return (
    <StatsSection title={t('screenShare')} icon={MonitorUp}>
      <StatsRow label={t('codec')} value={stats.codec.toUpperCase()} />
      {stats.encoder && (
        <StatsRow
          label={t('encoder')}
          value={stats.encoder.toUpperCase()}
          tone="good"
        />
      )}
      <StatsRow label={t('frameRate')} value={`${stats.encodedFps} fps`} />
      <StatsRow
        label={t('bitrate')}
        value={formatRate((stats.sentKbps * 1000) / 8)}
      />
    </StatsSection>
  );
});

export { NativeShareStatsSection };
