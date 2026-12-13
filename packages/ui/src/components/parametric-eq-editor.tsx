import {
  EQ_TYPES,
  effectivePreamp,
  eqCurve,
  hasGain,
  hasQ,
  isEqType,
  logFrequencies,
  type TEqBand,
  type TEqProfile
} from '@sharkord/shared';
import { useMemo, useRef, useState, type PointerEvent } from 'react';

const LEFT = 34,
  RIGHT = 590,
  TOP = 12,
  BOTTOM = 180;
const MIN_DB = -24,
  MAX_DB = 12;
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
const x = (frequency: number) =>
  LEFT + (Math.log10(clamp(frequency, 20, 20000) / 20) / 3) * (RIGHT - LEFT);
const y = (gain: number) =>
  TOP +
  ((MAX_DB - clamp(gain, MIN_DB, MAX_DB)) / (MAX_DB - MIN_DB)) * (BOTTOM - TOP);
const names: Record<TEqBand['type'], string> = {
  peaking: 'Bell',
  highpass: 'High-pass',
  lowpass: 'Low-pass',
  lowshelf: 'Low shelf',
  highshelf: 'High shelf',
  notch: 'Notch'
};

const Parameter = ({
  label,
  value,
  min,
  max,
  digits,
  onChange
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  digits: number;
  onChange: (value: number) => void;
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  const format = (n: number) => String(Number(n.toFixed(digits)));
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs">
      {label}
      <input
        className="w-full rounded border border-border bg-background px-2 py-1 text-sm tabular-nums"
        type="text"
        inputMode={digits ? 'decimal' : 'numeric'}
        value={draft ?? format(value)}
        maxLength={16}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={(event) => {
          if (
            draft !== null &&
            /^-?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(
              event.currentTarget.value.trim()
            )
          ) {
            const parsed = Number(
              event.currentTarget.value.trim().replace(',', '.')
            );
            if (Number.isFinite(parsed))
              onChange(clamp(Number(parsed.toFixed(digits)), min, max));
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
    </label>
  );
};

export const ParametricEqEditor = ({
  profile,
  onChange
}: {
  profile: TEqProfile;
  onChange: (bands: TEqBand[]) => void;
}) => {
  const [selected, setSelected] = useState(0);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ pointer: number; band: number } | null>(null);
  const bandsRef = useRef(profile.bands);
  bandsRef.current = profile.bands;
  const band = profile.bands[selected];
  const points = useMemo(() => {
    const frequencies = logFrequencies(240);
    return eqCurve(profile.bands, frequencies)
      .map((db, i) => `${x(frequencies[i]!)},${y(db)}`)
      .join(' ');
  }, [profile.bands]);
  const change = (index: number, update: Partial<TEqBand>) => {
    const bands = bandsRef.current.map((b, i) =>
      i === index ? { ...b, ...update } : b
    );
    // Pointer moves can occur before a React render. Keep the latest full set.
    bandsRef.current = bands;
    onChange(bands);
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const state = drag.current;
    const svg = svgRef.current;
    if (!state || state.pointer !== event.pointerId || !svg) return;
    const matrix = svg.getScreenCTM();
    const active = bandsRef.current[state.band];
    if (!matrix || !active) return;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const p = point.matrixTransform(matrix.inverse());
    const frequency = Math.round(
      20 * 10 ** (clamp((p.x - LEFT) / (RIGHT - LEFT), 0, 1) * 3)
    );
    const gain =
      Math.round(
        clamp(
          MAX_DB - ((p.y - TOP) / (BOTTOM - TOP)) * (MAX_DB - MIN_DB),
          -12,
          12
        ) * 10
      ) / 10;
    change(state.band, {
      frequency,
      ...(hasGain(active.type) ? { gain } : {})
    });
  };
  const stop = (event: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return (
    <div className="space-y-3">
      <svg
        ref={svgRef}
        viewBox="0 0 612 207"
        className="w-full touch-none select-none rounded-md border border-border bg-background/50"
        aria-label="Equalizer frequency response"
        onPointerMove={move}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={(event) => {
          if (drag.current?.pointer === event.pointerId) drag.current = null;
        }}
      >
        {[-24, -12, 0, 12].map((db) => (
          <g key={db}>
            <line
              x1={LEFT}
              x2={RIGHT}
              y1={y(db)}
              y2={y(db)}
              stroke="currentColor"
              opacity={db === 0 ? 0.35 : 0.13}
            />
            <text
              x={LEFT - 5}
              y={y(db) + 4}
              fontSize="10"
              fill="currentColor"
              opacity="0.7"
              textAnchor="end"
            >
              {db}
            </text>
          </g>
        ))}
        {[20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].map((f) => (
          <g key={f}>
            <line
              x1={x(f)}
              x2={x(f)}
              y1={TOP}
              y2={BOTTOM}
              stroke="currentColor"
              opacity="0.13"
            />
            <text
              x={x(f)}
              y="196"
              fontSize="10"
              fill="currentColor"
              opacity="0.7"
              textAnchor="middle"
            >
              {f >= 1000 ? `${f / 1000}k` : f}
            </text>
          </g>
        ))}
        <polyline
          points={points}
          fill="none"
          className="stroke-primary"
          strokeWidth="2.2"
          pointerEvents="none"
        />
        {profile.bands
          .map((b, i) => ({ b, i }))
          .sort((a, b) => Number(a.i === selected) - Number(b.i === selected))
          .map(({ b, i }) => (
            <g
              key={i}
              className="cursor-grab active:cursor-grabbing"
              onPointerDown={(event) => {
                if (
                  !event.isPrimary ||
                  (event.pointerType === 'mouse' && event.button !== 0) ||
                  !svgRef.current
                )
                  return;
                event.preventDefault();
                setSelected(i);
                drag.current = { pointer: event.pointerId, band: i };
                svgRef.current.setPointerCapture(event.pointerId);
              }}
            >
              <circle
                cx={x(b.frequency)}
                cy={y(hasGain(b.type) ? b.gain : 0)}
                r="11"
                fill="transparent"
              />
              <circle
                cx={x(b.frequency)}
                cy={y(hasGain(b.type) ? b.gain : 0)}
                r={i === selected ? 9 : 7}
                className={
                  i === selected
                    ? 'fill-primary stroke-primary-foreground'
                    : 'fill-background stroke-primary'
                }
                strokeWidth="1.5"
              />
              <text
                x={x(b.frequency)}
                y={y(hasGain(b.type) ? b.gain : 0) + 3}
                textAnchor="middle"
                fontSize="8"
                className={
                  i === selected ? 'fill-primary-foreground' : 'fill-foreground'
                }
                pointerEvents="none"
              >
                {i + 1}
              </text>
            </g>
          ))}
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex flex-wrap gap-1"
          role="group"
          aria-label="Select EQ band"
        >
          {profile.bands.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={i === selected}
              aria-label={`Band ${i + 1}`}
              className={`min-w-7 rounded border px-2 py-1 text-xs ${i === selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted'}`}
              onClick={() => setSelected(i)}
            >
              {i + 1}
            </button>
          ))}
        </div>
        <span className="text-xs tabular-nums text-muted-foreground">
          Preamp {effectivePreamp(profile).toFixed(1)} dB
        </span>
      </div>
      {band && (
        <div
          key={selected}
          className="grid grid-cols-2 items-end gap-2 sm:grid-cols-4"
        >
          <label className="flex min-w-0 flex-col gap-1 text-xs">
            Filter
            <select
              className="w-full rounded border border-border bg-background px-2 py-1 text-sm"
              value={band.type}
              onChange={(event) => {
                const type = event.currentTarget.value;
                if (isEqType(type)) change(selected, { type });
              }}
            >
              {EQ_TYPES.map((type) => (
                <option key={type} value={type}>
                  {names[type]}
                </option>
              ))}
            </select>
          </label>
          <Parameter
            label="Frequency (Hz)"
            value={band.frequency}
            min={20}
            max={20000}
            digits={0}
            onChange={(frequency) => change(selected, { frequency })}
          />
          {hasGain(band.type) && (
            <Parameter
              label="Gain (dB)"
              value={band.gain}
              min={-12}
              max={12}
              digits={1}
              onChange={(gain) => change(selected, { gain })}
            />
          )}
          {hasQ(band.type) && (
            <Parameter
              label="Q"
              value={band.q}
              min={0.1}
              max={10}
              digits={2}
              onChange={(q) => change(selected, { q })}
            />
          )}
        </div>
      )}
    </div>
  );
};
