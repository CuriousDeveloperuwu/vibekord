import { describe, expect, test } from 'bun:test';
import {
  VOCAL_PRESETS,
  effectivePreamp,
  eqCurve,
  exportApo,
  exportEasyEffects,
  exportNative,
  parseApo,
  parseEasyEffects,
  parseEqFile,
  validateProfile,
  webAudioQ
} from '../eq-profiles';
import { normalizeVoiceEffects } from '../voice-effects';

const natural = VOCAL_PRESETS[0]!;
const flat = VOCAL_PRESETS[8]!;

describe('vocal EQ profiles', () => {
  test('nine presets have ten valid bands', () => {
    expect(VOCAL_PRESETS).toHaveLength(9);
    for (const p of VOCAL_PRESETS)
      expect(validateProfile(p).bands).toHaveLength(10);
  });
  test('old peaking settings are preserved', () => {
    const s = normalizeVoiceEffects({
      eqEnabled: true,
      bands: [{ frequency: 250, gain: 2, q: 1.5 }]
    });
    expect(s.bands[0]).toEqual({
      type: 'peaking',
      frequency: 250,
      gain: 2,
      q: 1.5
    });
    expect(s.autoHeadroom).toBe(false);
    expect(s.preampDb).toBe(0);
  });
  test('native JSON preserves settings', () => {
    expect(parseEqFile(exportNative(natural), 'test.json').profile).toEqual(
      natural
    );
  });
  test('APO imports peaks, pass filters, shelves and notch', () => {
    const p = parseApo(
      'Preamp: -1 dB\nPreamp: -2 dB\nFilter 1: ON PK Fc 250 Hz Gain -2 dB Q 1.2\nFilter 2: ON HPQ Fc 80 Hz Q 0.707\nFilter 3: ON LS Fc 100 Hz Gain 2 dB\nFilter 4: ON NO Fc 1000 Hz Q 5\nFilter 5: OFF PK Fc 50 Hz Gain 6 dB Q 1',
      'Test'
    );
    expect(p.preampDb).toBe(-3);
    expect(p.bands.slice(0, 4).map((b) => b.type)).toEqual([
      'peaking',
      'highpass',
      'lowshelf',
      'notch'
    ]);
  });
  test('APO export round trips including Flat', () => {
    for (const p of [natural, flat]) {
      const restored = parseApo(exportApo(p), p.name);
      expect(
        restored.bands.filter((b) => b.type !== 'peaking' || b.gain !== 0)
      ).toEqual(p.bands.filter((b) => b.type !== 'peaking' || b.gain !== 0));
      expect(effectivePreamp(restored)).toBeCloseTo(effectivePreamp(p), 3);
    }
  });
  test('EasyEffects input export round trips supported filters', () => {
    const restored = parseEasyEffects(
      JSON.parse(exportEasyEffects(natural)),
      natural.name
    );
    expect(restored.bands).toEqual(natural.bands);
    expect(effectivePreamp(restored)).toBeCloseTo(effectivePreamp(natural), 3);
  });
  test('reject output-only, stereo-split and unsupported EQ', () => {
    expect(() => parseEasyEffects({ output: {} }, 'Test')).toThrow();
    const p = JSON.parse(exportEasyEffects(natural));
    p.input['equalizer#0']['split-channels'] = true;
    expect(() => parseEasyEffects(p, 'Test')).toThrow();
    expect(() => parseApo('Include: malicious.txt', 'Test')).toThrow();
    expect(() =>
      parseApo('Filter: ON IIR Order 2 Coefficients 1 1 1 1 1 1', 'Test')
    ).toThrow();
  });
  test('reject excess bands and out of range values', () => {
    expect(() =>
      parseApo(
        Array(11).fill('Filter: ON PK Fc 250 Hz Gain 1 dB Q 1').join('\n'),
        'Test'
      )
    ).toThrow();
    expect(() =>
      parseApo('Filter: ON PK Fc 25000 Hz Gain 1 dB Q 1', 'Test')
    ).toThrow();
    expect(() =>
      parseApo('Filter: ON PK Fc 100 Hz Gain 99 dB Q 1', 'Test')
    ).toThrow();
  });
  test('frequency response and Q conversion', () => {
    const b = { type: 'peaking' as const, frequency: 1000, gain: 6, q: 1 };
    expect(eqCurve([b], [1000])[0]).toBeCloseTo(6, 5);
    expect(eqCurve(flat.bands, [20, 1000, 20000])).toEqual([0, 0, 0]);
    expect(
      webAudioQ({ type: 'highpass', frequency: 80, gain: 0, q: Math.SQRT1_2 })
    ).toBeCloseTo(-3.0103, 4);
  });
  test('headroom preserves existing attenuation and never boosts', () => {
    const p = {
      ...natural,
      bands: [{ type: 'peaking' as const, frequency: 1000, gain: 6, q: 1 }]
    };
    expect(effectivePreamp(p)).toBe(-6.5);
    expect(effectivePreamp({ ...p, preampDb: -10 })).toBe(-10);
    expect(effectivePreamp({ ...p, preampDb: 4, autoHeadroom: false })).toBe(4);
  });
});
