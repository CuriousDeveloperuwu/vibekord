import {
  GLOBAL_NOISE_MODES,
  type TGlobalDeviceSettings
} from '@sharkord/shared';
import { memo, useCallback, useId, type ReactNode } from 'react';
import { Switch } from './switch';

export type TNoiseMode = TGlobalDeviceSettings['noiseSuppression'];

type TProps = {
  settings: Pick<
    TGlobalDeviceSettings,
    | 'noiseSuppression'
    | 'echoCancellation'
    | 'autoGainControl'
    | 'noiseGateEnabled'
  >;
  labels: {
    suppression: string;
    off: string;
    echoCancellation: string;
    browserGain: string;
    gate: string;
  };
  gateUnavailable?: boolean;
  suppressionHelp?: ReactNode;
  onSuppressionChange: (value: TNoiseMode) => void;
  onEchoChange: (checked: boolean) => void;
  onBrowserGainChange: (checked: boolean) => void;
  onGateChange: (checked: boolean) => void;
};

export const noiseModeLabel = (mode: TNoiseMode, off: string) => {
  switch (mode) {
    case 'none':
      return off;
    case 'standard':
      return 'WebRTC';
    case 'rnnoise':
      return 'RNNoise';
    case 'deepfilternet':
      return 'DeepFilterNet3';
  }
};

export const VoiceCaptureSettings = memo(
  ({
    settings,
    labels,
    gateUnavailable,
    suppressionHelp,
    onSuppressionChange,
    onEchoChange,
    onBrowserGainChange,
    onGateChange
  }: TProps) => {
    const id = useId();
    const selectMode = useCallback(
      (event: React.ChangeEvent<HTMLSelectElement>) => {
        const value = event.currentTarget.value;
        const mode = GLOBAL_NOISE_MODES.find((option) => option === value);
        if (mode) onSuppressionChange(mode);
      },
      [onSuppressionChange]
    );

    return (
      <div className="space-y-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <label className="text-sm font-medium" htmlFor={id}>
              {labels.suppression}
            </label>
            {suppressionHelp}
          </div>
          <select
            id={id}
            className="w-full max-w-92 rounded border border-border bg-background px-2 py-1 text-sm"
            value={settings.noiseSuppression}
            onChange={selectMode}
          >
            {GLOBAL_NOISE_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {noiseModeLabel(mode, labels.off)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center justify-between gap-3 text-sm">
          <label htmlFor={id + '-echo'}>{labels.echoCancellation}</label>
          <Switch
            id={id + '-echo'}
            checked={settings.echoCancellation}
            onCheckedChange={onEchoChange}
          />
        </div>
        <div className="flex items-center justify-between gap-3 text-sm">
          <label htmlFor={id + '-gain'}>{labels.browserGain}</label>
          <Switch
            id={id + '-gain'}
            checked={settings.autoGainControl}
            onCheckedChange={onBrowserGainChange}
          />
        </div>
        <div className="flex items-center justify-between gap-3 text-sm">
          <label htmlFor={id + '-gate'}>{labels.gate}</label>
          <Switch
            id={id + '-gate'}
            checked={settings.noiseGateEnabled}
            disabled={gateUnavailable}
            onCheckedChange={onGateChange}
          />
        </div>
      </div>
    );
  }
);
VoiceCaptureSettings.displayName = 'VoiceCaptureSettings';
