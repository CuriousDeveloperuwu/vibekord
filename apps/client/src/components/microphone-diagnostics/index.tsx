import type { TMicrophoneDspStatus } from '@/helpers/audio-worklet/microphone-dsp-status';
import { formatEchoCancellation } from '@/helpers/audio-worklet/speech-cleanup';
import { MicrophoneTestStatus, noiseModeLabel } from '@sharkord/ui';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';

const engineModes = {
  none: 'none',
  browser: 'standard',
  rnnoise: 'rnnoise',
  deep: 'deepfilternet'
} as const;

export const MicrophoneDiagnostics = memo(
  ({ status }: { status: TMicrophoneDspStatus }) => {
    const { t } = useTranslation('settings');
    if (status.phase === 'idle') return null;

    const off = t('noiseSuppressionNone');
    const unknown = t('micStatus.unknown');
    const requested = status.requestedEngine
      ? noiseModeLabel(engineModes[status.requestedEngine], off)
      : unknown;
    const phaseKey = status.phase === 'active' ? 'unknown' : status.phase;
    const active =
      status.phase === 'active' && status.engine
        ? noiseModeLabel(engineModes[status.engine], off)
        : t(`micStatus.phase.${phaseKey}`);
    const echo =
      status.echoCancellation &&
      formatEchoCancellation(
        status.echoCancellation,
        status.echoCancellationRequested
      );
    const metrics = status.processingLoad;
    const percent = new Intl.NumberFormat(undefined, {
      style: 'percent',
      maximumFractionDigits: 1
    });

    return (
      <div className="space-y-2">
        <MicrophoneTestStatus
          labels={{
            requested: t('micStatus.requested'),
            active: t('micStatus.activeProcessing'),
            inputRate: t('micStatus.inputRate'),
            contextRate: t('micStatus.contextRate'),
            unknown
          }}
          requested={requested}
          active={active}
          inputSampleRate={status.inputSampleRate}
          contextSampleRate={status.sampleRate}
        />
        {echo && <p className="text-xs">{echo}</p>}
        {status.clipping && (
          <p className="text-xs" role="status">
            {t('microphoneClipping')}
          </p>
        )}
        {status.fallbackReason && (
          <p className="text-xs" role="status">
            {t(`micStatus.fallback.${status.fallbackReason}`)}
          </p>
        )}
        {status.overloadLoad !== undefined && (
          <p className="text-xs">
            {t('micStatus.overloadLoad', {
              value: percent.format(status.overloadLoad)
            })}
          </p>
        )}
        {metrics && (
          <dl className="text-xs">
            <dt className="font-medium">{t('micStatus.processingLoad')}</dt>
            <dd>{percent.format(metrics.p95Load)}</dd>
            <dt className="font-medium">{t('micStatus.slowFrames')}</dt>
            <dd>
              {metrics.slowFrames} / {metrics.frames}
            </dd>
          </dl>
        )}
      </div>
    );
  }
);
MicrophoneDiagnostics.displayName = 'MicrophoneDiagnostics';
