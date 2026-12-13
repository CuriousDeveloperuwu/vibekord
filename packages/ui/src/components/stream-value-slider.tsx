import { parseStreamNumber, snapStreamNumber } from '@sharkord/shared';
import { useId, useState } from 'react';

type TProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  scale?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
};

// Internal values are integers: FPS or kbit/s. Only the displayed bitrate is Mbps.
export const StreamValueSlider = ({
  label,
  value,
  min,
  max,
  step,
  unit,
  scale = 1,
  disabled,
  onChange
}: TProps) => {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = snapStreamNumber(value, min, max, step);
  const format = (n: number) =>
    new Intl.NumberFormat(undefined, {
      useGrouping: false,
      maximumFractionDigits: 3
    }).format(n / scale);
  const parse = (raw: string) => {
    const n = parseStreamNumber(raw, scale !== 1);
    return n === undefined ? undefined : n * scale;
  };
  const apply = (n: number) => onChange(snapStreamNumber(n, min, max, step));
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <div className="flex items-center gap-2">
          <input
            id={id}
            className="w-24 rounded-md border border-border bg-background px-2 py-1 text-right text-sm tabular-nums"
            type="text"
            inputMode={scale === 1 ? 'numeric' : 'decimal'}
            disabled={disabled || min === max}
            value={draft ?? format(shown)}
            maxLength={16}
            onChange={(event) => {
              const raw = event.currentTarget.value;
              setDraft(raw);
              const n = parse(raw);
              if (n !== undefined && n >= min && n <= max) apply(n);
            }}
            onBlur={(event) => {
              // Do not quantize an untouched legacy value just because it gained focus.
              if (draft !== null) {
                const n = parse(event.currentTarget.value);
                if (n !== undefined) apply(n);
              }
              setDraft(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
          />
          <span className="text-xs text-muted-foreground">{unit}</span>
        </div>
      </div>
      <input
        className="w-full cursor-pointer accent-primary disabled:cursor-not-allowed"
        aria-label={`${label} (${unit})`}
        type="range"
        min={min}
        max={max}
        step={step}
        value={shown}
        disabled={disabled || min === max}
        onChange={(event) => {
          setDraft(null);
          apply(event.currentTarget.valueAsNumber);
        }}
      />
      <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>
          {format(min)} {unit}
        </span>
        <span>
          {format(max)} {unit}
        </span>
      </div>
    </div>
  );
};
