import type { TEqProfile, TVoiceEffects } from '@sharkord/shared';
import { useCallback, useState } from 'react';
import { StreamValueSlider } from './stream-value-slider';
import { Switch } from './switch';
import { VocalEqProfiles } from './vocal-eq-profiles';

const NumberField = ({
  label,
  value,
  min,
  max,
  step = 1,
  onChange
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs">
      {label}
      <input
        className="w-full rounded border border-border bg-background px-2 py-1 text-sm"
        type="number"
        min={min}
        max={max}
        step={step}
        value={draft ?? String(Number(value.toFixed(2)))}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={(event) => {
          const next = event.currentTarget.valueAsNumber;
          if (Number.isFinite(next)) onChange(next);
          setDraft(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  );
};

export const VoiceEffectsEditor = ({
  settings: s,
  deEsserLabel,
  adaptiveGainLabel,
  onApply: update,
  savedProfiles,
  onSaveProfiles,
  onReset
}: {
  settings: TVoiceEffects;
  deEsserLabel: string;
  adaptiveGainLabel: string;
  onApply: (patch: Partial<TVoiceEffects>) => void;
  savedProfiles: TEqProfile[];
  onSaveProfiles: (profiles: TEqProfile[]) => void;
  onReset: () => void;
}) => {
  const setDeEsser = useCallback(
    (value: number) => {
      update({ deEsserDb: value / 10 });
    },
    [update]
  );
  const setAdaptiveGain = useCallback(
    (adaptiveGain: boolean) => {
      update({ adaptiveGain });
    },
    [update]
  );

  return (
    <section className="space-y-5 border-t border-border pt-5">
      <div className="space-y-3">
        <h3 className="text-base font-semibold">Microphone processing</h3>
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>Strong noise suppression (DeepFilterNet3)</span>
          <Switch
            aria-label="Strong noise suppression"
            checked={s.strongCleanup}
            onCheckedChange={(strongCleanup) => update({ strongCleanup })}
          />
        </div>
        <NumberField
          label="Microphone gain (dB)"
          value={s.gainDb}
          min={-24}
          max={12}
          step={0.5}
          onChange={(gainDb) => update({ gainDb })}
        />
        <div className="flex items-center justify-between border-t border-border pt-4">
          <h3 className="text-base font-semibold">Equalizer</h3>
          <Switch
            aria-label="Equalizer"
            checked={s.eqEnabled}
            onCheckedChange={(eqEnabled) => update({ eqEnabled })}
          />
        </div>
        <VocalEqProfiles
          settings={s}
          onApply={update}
          saved={savedProfiles}
          onSaveProfiles={onSaveProfiles}
        />
        <StreamValueSlider
          label={deEsserLabel}
          value={s.deEsserDb * 10}
          min={0}
          max={120}
          step={5}
          scale={10}
          unit="dB"
          onChange={setDeEsser}
        />
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>{adaptiveGainLabel}</span>
          <Switch
            aria-label={adaptiveGainLabel}
            checked={s.adaptiveGain}
            onCheckedChange={setAdaptiveGain}
          />
        </div>
        <div className="flex items-center justify-between border-t border-border pt-4">
          <h3 className="text-base font-semibold">Compressor</h3>
          <Switch
            aria-label="Compressor"
            checked={s.compressorEnabled}
            onCheckedChange={(compressorEnabled) =>
              update({ compressorEnabled })
            }
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <NumberField
            label="Threshold (dB)"
            value={s.thresholdDb}
            min={-60}
            max={0}
            step={1}
            onChange={(thresholdDb) => update({ thresholdDb })}
          />
          <NumberField
            label="Ratio"
            value={s.ratio}
            min={1}
            max={20}
            step={0.5}
            onChange={(ratio) => update({ ratio })}
          />
        </div>
        <div className="flex items-center justify-between border-t border-border pt-4">
          <h3 className="text-base font-semibold">Limiter</h3>
          <Switch
            aria-label="Limiter"
            checked={s.limiterEnabled}
            onCheckedChange={(limiterEnabled) => update({ limiterEnabled })}
          />
        </div>
        <NumberField
          label="Ceiling (dBFS)"
          value={s.ceilingDb}
          min={-12}
          max={-0.5}
          step={0.5}
          onChange={(ceilingDb) => update({ ceilingDb })}
        />
        <button
          type="button"
          className="rounded border border-border px-3 py-1 text-sm"
          onClick={onReset}
        >
          Reset voice effects
        </button>
      </div>
    </section>
  );
};
