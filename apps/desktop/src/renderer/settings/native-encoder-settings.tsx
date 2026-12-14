import {
  Button,
  Group,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@sharkord/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TDesktopSettings } from '../../shared/desktop-settings';
import {
  isNativeEncoderSelection,
  NATIVE_ENCODER_BACKENDS,
  NATIVE_ENCODER_SELECTIONS,
  type TNativeEncoderReport,
  type TNativeEncoderSelection,
  type TNativeEncoderStatus
} from '../../shared/native-encoder';

const labels: Record<Exclude<TNativeEncoderSelection, 'auto'>, string> = {
  nvenc: 'NVIDIA NVENC',
  qsv: 'Intel Quick Sync',
  vaapi: 'VA-API',
  amf: 'AMD AMF'
};

const NativeEncoderSettings = ({
  settings,
  probeOnly = false
}: {
  settings: TDesktopSettings;
  probeOnly?: boolean;
}) => {
  const { t } = useTranslation();
  const [report, setReport] = useState<TNativeEncoderReport>();
  const [checking, setChecking] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const canCheck = !!window.desktop.getNativeEncoderReport;
  const labelStatus = (status: TNativeEncoderStatus | undefined) => {
    if (status === 'usable') return t('settings.encoderUsable');
    if (status === 'unavailable') return t('settings.encoderUnavailable');
    if (status === 'failed') return t('settings.encoderFailed');
    return t('settings.encoderNotTested');
  };
  const check = async () => {
    if (checking || !window.desktop.getNativeEncoderReport) return;
    setChecking(true);
    setReport(undefined);
    try {
      setReport(await window.desktop.getNativeEncoderReport());
    } catch {
      setReport({
        status: 'failed',
        h264: null,
        av1: null,
        activeBackend: null
      });
    } finally {
      setChecking(false);
    }
  };
  const change = async (value: string) => {
    if (!isNativeEncoderSelection(value)) return;
    setSaveFailed(false);
    try {
      await window.desktop.updateSettings({ nativeEncoderBackend: value });
    } catch {
      setSaveFailed(true);
    }
  };

  const title = t('settings.nativeEncoderBackend');
  const statusText = checking
    ? t('settings.encoderChecking')
    : !canCheck || report?.status === 'unavailable'
      ? t('settings.encoderProbeUnavailable')
      : report?.status === 'busy'
        ? t('settings.encoderBusy')
        : report?.status === 'failed'
          ? t('settings.encoderProbeFailed')
          : report?.status === 'ready'
            ? t('settings.encoderProbeReady')
            : '';

  return (
    <Group
      label={title}
      description={
        probeOnly
          ? t('settings.windowsNativeEncoderDescription')
          : t('settings.nativeEncoderDescription')
      }
    >
      <div className="space-y-2">
        <Select
          disabled={probeOnly}
          value={settings.nativeEncoderBackend ?? 'auto'}
          onValueChange={(value) => void change(value)}
        >
          <SelectTrigger className="w-full max-w-92" aria-label={title}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {NATIVE_ENCODER_SELECTIONS.map((value) => (
              <SelectItem key={value} value={value}>
                {value === 'auto' ? t('settings.encoderAuto') : labels[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {saveFailed && (
          <p role="alert" className="text-xs text-destructive">
            {t('settings.encoderSaveFailed')}
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={!canCheck || checking}
          onClick={() => void check()}
        >
          {checking
            ? t('settings.encoderChecking')
            : t('settings.encoderCheck')}
        </Button>
        <div role="status" className={statusText ? 'text-xs' : 'sr-only'}>
          {statusText}
        </div>
        {report && (
          <div className="space-y-2 text-xs">
            {report.activeBackend && (
              <p>
                {t('settings.encoderActiveAtCheck', {
                  encoder: labels[report.activeBackend]
                })}
              </p>
            )}
            {(report.h264 || report.av1) && (
              <table className="w-full text-left">
                <caption className="mb-1 text-left text-muted-foreground">
                  {t('settings.encoderTestProfile', {
                    profile: '720p60 · 4 Mbps'
                  })}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{title}</th>
                    <th scope="col">H.264</th>
                    <th scope="col">AV1</th>
                  </tr>
                </thead>
                <tbody>
                  {NATIVE_ENCODER_BACKENDS.map((backend) => (
                    <tr key={backend}>
                      <th scope="row" className="font-normal">
                        {labels[backend]}
                      </th>
                      <td>
                        {labelStatus(report.h264?.[backend])}
                        {report.fps?.h264?.[backend] &&
                          ` · ${report.fps.h264[backend]} FPS`}
                      </td>
                      <td>
                        {labelStatus(report.av1?.[backend])}
                        {report.fps?.av1?.[backend] &&
                          ` · ${report.fps.av1[backend]} FPS`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </Group>
  );
};

export { NativeEncoderSettings };
