import { memo, useEffect, useRef, useState } from 'react';
import { Slider } from './slider';

type TProps = {
  isTesting: boolean;
  noiseGateEnabled: boolean;
  noiseGateControlsDisabled?: boolean;
  noiseGateThresholdDb: number | undefined;
  onThresholdChange: (value: number) => void;
  getAudioLevelSnapshot: () => number;
};
const MIN_DB = -70;
const MAX_DB = 0;
const DEFAULT_THRESHOLD_DB = -48;
const clampDb = (value: number) => Math.max(MIN_DB, Math.min(MAX_DB, value));
const percent = (db: number) =>
  ((clampDb(db) - MIN_DB) / (MAX_DB - MIN_DB)) * 100;
const PEAK_HOLD_MS = 2500;
const PEAK_DECAY_PER_MS = 0.22;

// Same integrated threshold/meter interaction as the original client control.
export const MicrophoneLevelMeter = memo(
  ({
    isTesting,
    noiseGateEnabled,
    noiseGateControlsDisabled = false,
    noiseGateThresholdDb,
    onThresholdChange,
    getAudioLevelSnapshot
  }: TProps) => {
    const [level, setLevel] = useState(0);
    const [peak, setPeak] = useState(0);
    const state = useRef({ level: 0, peak: 0, holdUntil: 0, lastTime: 0 });
    useEffect(() => {
      state.current = { level: 0, peak: 0, holdUntil: 0, lastTime: 0 };
      setLevel(0);
      setPeak(0);
      if (!isTesting) return;
      let frame = 0;
      const update = (time: number) => {
        const target = Math.max(0, Math.min(100, getAudioLevelSnapshot()));
        const current = state.current;
        const next =
          current.level +
          (target - current.level) * (target > current.level ? 0.5 : 0.22);
        current.level = Math.abs(target - next) < 0.1 ? target : next;
        if (target >= current.peak) {
          current.peak = target;
          current.holdUntil = time + PEAK_HOLD_MS;
        } else if (time > current.holdUntil) {
          current.peak = Math.max(
            current.level,
            current.peak -
              Math.max(0, time - (current.lastTime || time)) * PEAK_DECAY_PER_MS
          );
        }
        current.lastTime = time;
        setLevel(Math.round(current.level));
        setPeak(Math.round(current.peak));
        frame = requestAnimationFrame(update);
      };
      frame = requestAnimationFrame(update);
      return () => cancelAnimationFrame(frame);
    }, [isTesting, getAudioLevelSnapshot]);
    const threshold = clampDb(noiseGateThresholdDb ?? DEFAULT_THRESHOLD_DB);
    const fill =
      level >= 66
        ? 'bg-green-600'
        : level >= 33
          ? 'bg-green-500'
          : 'bg-green-300';
    return (
      <div className="space-y-2 py-2">
        <div className="relative h-3 w-full">
          <div className="absolute inset-0 overflow-hidden rounded-full bg-muted">
            {noiseGateEnabled && (
              <div
                className="absolute inset-y-0 left-0 bg-yellow-200/70"
                style={{ width: `${percent(threshold)}%` }}
              />
            )}
            <div
              className={`absolute inset-y-0 left-0 ${fill} transition-[background-color] duration-75`}
              style={{ width: `${level}%` }}
            />
            {isTesting && (
              <div
                className="absolute inset-y-0 w-[2px] -translate-x-1/2 rounded-full bg-white/90 shadow-sm"
                style={{ left: `${peak}%` }}
              />
            )}
          </div>
          {noiseGateEnabled && (
            <Slider
              aria-label="Noise gate threshold"
              className="absolute inset-0 z-10 [&_[data-slot=slider-track]]:h-full [&_[data-slot=slider-track]]:bg-transparent [&_[data-slot=slider-range]]:bg-transparent [&_[data-slot=slider-thumb]]:size-[26px] [&_[data-slot=slider-thumb]]:border-yellow-500 [&_[data-slot=slider-thumb]]:bg-white [&_[data-slot=slider-thumb]]:shadow-sm"
              min={MIN_DB}
              max={MAX_DB}
              step={1}
              value={[threshold]}
              disabled={noiseGateControlsDisabled}
              onValueChange={([value]) => {
                if (value !== undefined) onThresholdChange(value);
              }}
            />
          )}
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
          <span>{MIN_DB} dB</span>
          <span>
            {noiseGateEnabled
              ? `Gate: ${threshold} dB`
              : isTesting
                ? `${Math.round(MIN_DB + (level / 100) * (MAX_DB - MIN_DB))} dB`
                : ''}
          </span>
          <span>{MAX_DB} dB</span>
        </div>
      </div>
    );
  }
);
MicrophoneLevelMeter.displayName = 'MicrophoneLevelMeter';
