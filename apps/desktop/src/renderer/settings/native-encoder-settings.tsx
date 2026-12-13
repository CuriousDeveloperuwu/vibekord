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
    if (status === 'usable') return t('settings.encoderUsable', { defaultValue: 'Usable' });
    if (status === 'unavailable') return t('settings.encoderUnavailable', { defaultValue: 'Unavailable' });
    if (status === 'failed') return t('settings.encoderFailed', { defaultValue: 'Test failed' });
    return '—';
  };
  const check = async () => {
    if (checking || !window.desktop.getNativeEncoderReport) return;
    setChecking(true);
    setReport(undefined);
    try {
      setReport(await window.desktop.getNativeEncoderReport());
    } catch {
      setReport({ status: 'failed', h264: null, av1: null, activeBackend: null });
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
  return (
    <Group
      label={t('settings.nativeEncoderBackend', { defaultValue: 'OBS hardware encoder' })}
      description={
        probeOnly
          ? t('settings.windowsNativeEncoderDescription', {
              defaultValue:
                'Test a locally staged OBS runtime. OBS screen sharing is not enabled on Windows yet.'
            })
          : t('settings.nativeEncoderDescription', {
              defaultValue:
                'Used for the next OBS screen share. Auto picks an available hardware encoder.'
            })
      }
    >
      <div className="space-y-2">
        <Select
          disabled={probeOnly}
          value={settings.nativeEncoderBackend ?? 'auto'}
          onValueChange={(value) => void change(value)}
        >
          <SelectTrigger className="w-full max-w-92">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {NATIVE_ENCODER_SELECTIONS.map((value) => (
              <SelectItem key={value} value={value}>
                {value === 'auto' ? t('settings.encoderAuto', { defaultValue: 'Auto' }) : labels[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {saveFailed && <p role="alert" className="text-xs text-destructive">{t('settings.encoderSaveFailed', { defaultValue: 'Could not save encoder selection.' })}</p>}
        <Button type="button" variant="outline" disabled={!canCheck || checking} onClick={() => void check()}>
          {checking ? t('settings.encoderChecking', { defaultValue: 'Testing encoders…' }) : t('settings.encoderCheck', { defaultValue: 'Test available encoders' })}
        </Button>
        {report && (
          <div className="space-y-2 text-xs" aria-live="polite">
            {report.status === 'busy' && <p>{t('settings.encoderBusy', { defaultValue: 'Stop the OBS stream or wait for the other test to finish.' })}</p>}
            {report.status === 'unavailable' && <p>{t('settings.encoderProbeUnavailable', { defaultValue: 'Native OBS is unavailable on this installation.' })}</p>}
            {report.status === 'failed' && <p>{t('settings.encoderProbeFailed', { defaultValue: 'The encoder test did not complete.' })}</p>}
            {report.activeBackend && <p>{t('settings.encoderActiveAtCheck', { defaultValue: 'Active encoder at check:' })} {labels[report.activeBackend]}</p>}
            {(report.h264 || report.av1) && (
              <>
                <p className="text-muted-foreground">720p60 · 4 Mbps</p>
                <table className="w-full text-left">
                  <thead><tr><th>{t('settings.nativeEncoderBackend', { defaultValue: 'OBS hardware encoder' })}</th><th>H.264</th><th>AV1</th></tr></thead>
                  <tbody>
                    {NATIVE_ENCODER_BACKENDS.map((backend) => (
                      <tr key={backend}>
                        <td>{labels[backend]}</td>
                        <td>{labelStatus(report.h264?.[backend])}</td>
                        <td>{labelStatus(report.av1?.[backend])}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        )}
      </div>
    </Group>
  );
};

export { NativeEncoderSettings };
