import { describe, expect, test } from 'bun:test';
import {
  createDefaultGlobalMediaPreferences,
  parseGlobalMediaPreferences,
  parseSharedMediaPreferences,
  pickGlobalDeviceSettings
} from '../global-media-preferences';

describe('retired DTLN settings compatibility', () => {
  test('migrates a version-1 backup without losing unrelated preferences', () => {
    const current = createDefaultGlobalMediaPreferences();
    current.devices.echoCancellation = false;
    current.devices.noiseGateEnabled = true;
    current.preferredDevices.microphone = 'USB microphone';
    current.effects.gainDb = 3;
    const { microphoneEqBindings, ...old } = current;
    expect(microphoneEqBindings).toEqual([]);
    const { adaptiveGain, deEsserDb, ...effects } = old.effects;
    expect(adaptiveGain).toBe(false);
    expect(deEsserDb).toBe(0);
    const legacy = {
      ...old,
      version: 1,
      devices: { ...old.devices, noiseSuppression: 'dtln' },
      effects
    };
    expect(parseGlobalMediaPreferences(legacy)).toEqual(current);
    expect(legacy.devices.noiseSuppression).toBe('dtln');
  });

  test('migrates version-1 desktop bridge payloads without changing their version', () => {
    const current = createDefaultGlobalMediaPreferences();
    const legacy = {
      version: 1 as const,
      devices: { ...current.devices, noiseSuppression: 'dtln' },
      preferredDevices: current.preferredDevices,
      effects: current.effects
    };
    expect(parseSharedMediaPreferences(legacy)).toEqual({
      ...legacy,
      devices: current.devices
    });
    expect(legacy.devices.noiseSuppression).toBe('dtln');
  });

  test('migrates old browser settings exported into global preferences', () => {
    const { devices } = createDefaultGlobalMediaPreferences();
    const legacy = { ...devices, noiseSuppression: 'dtln' };
    expect(pickGlobalDeviceSettings(legacy)).toEqual(devices);
    expect(legacy.noiseSuppression).toBe('dtln');
  });

  test('preserves active suppression choices, including explicit off', () => {
    for (const noiseSuppression of [
      'none',
      'standard',
      'rnnoise',
      'deepfilternet'
    ] as const) {
      const current = createDefaultGlobalMediaPreferences();
      current.devices.noiseSuppression = noiseSuppression;
      expect(parseGlobalMediaPreferences(current)).toEqual(current);
      expect(pickGlobalDeviceSettings(current.devices)).toEqual(
        current.devices
      );
    }
  });

  test('does not reintroduce DTLN as a valid current settings mode', () => {
    const current = createDefaultGlobalMediaPreferences();
    const invalid = {
      ...current,
      devices: { ...current.devices, noiseSuppression: 'dtln' }
    };
    expect(parseGlobalMediaPreferences(invalid)).toBeNull();
  });
});
