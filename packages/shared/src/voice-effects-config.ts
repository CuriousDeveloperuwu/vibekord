import { flatBands, isEqType, type TEqBand } from './vocal-eq';

export type TVoiceEffects = {
  strongCleanup: boolean;
  deEsserDb: number;
  adaptiveGain: boolean;
  eqEnabled: boolean;
  bands: TEqBand[];
  preampDb: number;
  autoHeadroom: boolean;
  gainDb: number;
  compressorEnabled: boolean;
  thresholdDb: number;
  ratio: number;
  limiterEnabled: boolean;
  ceilingDb: number;
};
export const createDefaultVoiceEffects = (): TVoiceEffects => ({
  strongCleanup: false,
  deEsserDb: 0,
  adaptiveGain: false,
  eqEnabled: false,
  bands: flatBands(),
  preampDb: 0,
  autoHeadroom: false,
  gainDb: 0,
  compressorEnabled: false,
  thresholdDb: -18,
  ratio: 3,
  limiterEnabled: false,
  ceilingDb: -1
});
const number = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
export const normalizeVoiceEffects = (value: unknown): TVoiceEffects => {
  const d = createDefaultVoiceEffects();
  const v =
    value && typeof value === 'object' ? (value as Partial<TVoiceEffects>) : {};
  return {
    strongCleanup: v.strongCleanup === true,
    deEsserDb: number(v.deEsserDb, 0, 0, 12),
    adaptiveGain: v.adaptiveGain === true,
    eqEnabled: v.eqEnabled === true,
    bands: d.bands.map((band, i) => ({
      type: isEqType(v.bands?.[i]?.type) ? v.bands![i]!.type : 'peaking',
      frequency: number(v.bands?.[i]?.frequency, band.frequency, 20, 20000),
      gain: number(v.bands?.[i]?.gain, 0, -12, 12),
      q: number(v.bands?.[i]?.q, 1, 0.1, 10)
    })),
    preampDb: number(v.preampDb, 0, -60, 12),
    autoHeadroom: v.autoHeadroom === true,
    gainDb: number(v.gainDb, 0, -24, 12),
    compressorEnabled: v.compressorEnabled === true,
    thresholdDb: number(v.thresholdDb, -18, -60, 0),
    ratio: number(v.ratio, 3, 1, 20),
    limiterEnabled: v.limiterEnabled === true,
    ceilingDb: number(v.ceilingDb, -1, -12, -0.5)
  };
};
