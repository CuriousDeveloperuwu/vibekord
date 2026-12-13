import { describe, expect, test } from 'bun:test';
import {
  createDefaultGlobalMediaPreferences,
  desktopMediaForServer,
  legacyDesktopMediaPreferences,
  normalizeDesktopMedia,
  parseGlobalMediaPreferences,
  parseSharedMediaPreferences,
  pickGlobalDeviceSettings,
  resolveDesktopPreferredDevice,
  resolvePreferredDevice,
  sharedMediaForServer
} from '../global-media-preferences';
import { VOCAL_PRESETS } from '../vocal-eq';

describe('global media preferences', () => {
  test('preserves older backups and rejects invalid de-esser strengths', () => {
    const preferences = createDefaultGlobalMediaPreferences();
    preferences.effects.gainDb = 4;
    const { adaptiveGain, deEsserDb, ...legacyEffects } = preferences.effects;
    expect(deEsserDb).toBe(0);
    expect(adaptiveGain).toBe(false);
    const { microphoneEqBindings, ...versionTwo } = preferences;
    expect(microphoneEqBindings).toEqual([]);
    const legacy = { ...versionTwo, version: 1, effects: legacyEffects };
    expect(parseGlobalMediaPreferences(legacy)).toEqual(preferences);
    expect(
      parseGlobalMediaPreferences({
        ...legacy,
        devices: { ...legacy.devices, noiseSuppression: 'dtln' }
      })
    ).toEqual(preferences);
    expect(parseGlobalMediaPreferences(versionTwo)).toBeNull();
    expect(
      parseGlobalMediaPreferences({
        ...legacy,
        effects: { ...legacyEffects, deEsserDb: 20 }
      })
    ).toBeNull();
  });
  test('round trips a full configuration including saved vocal profiles', () => {
    const p = createDefaultGlobalMediaPreferences();
    p.profiles = [VOCAL_PRESETS[0]!];
    p.preferredDevices.microphone = 'USB microphone';
    p.effects.eqEnabled = true;
    p.effects.deEsserDb = 5.5;
    expect(parseGlobalMediaPreferences(JSON.parse(JSON.stringify(p)))).toEqual(
      p
    );
  });
  test('does not expose local device IDs or unrelated data during migration', () => {
    const p = createDefaultGlobalMediaPreferences();
    expect(
      pickGlobalDeviceSettings({
        ...p.devices,
        microphoneId: 'private-id',
        serverToken: 'secret'
      })
    ).toEqual(p.devices);
    expect(
      parseGlobalMediaPreferences({
        ...p,
        devices: { ...p.devices, microphoneId: 'private-id' }
      })
    ).toBeNull();
    expect(
      parseGlobalMediaPreferences({ ...p, credentials: 'secret' })
    ).toBeNull();
  });
  test('rejects invalid numbers and modes instead of resetting them silently', () => {
    const p = createDefaultGlobalMediaPreferences();
    expect(
      parseGlobalMediaPreferences({
        ...p,
        devices: { ...p.devices, screenFramerate: Infinity }
      })
    ).toBeNull();
    expect(
      parseGlobalMediaPreferences({
        ...p,
        devices: { ...p.devices, noiseSuppression: 'bogus' }
      })
    ).toBeNull();
    expect(
      parseGlobalMediaPreferences({
        ...p,
        effects: { ...p.effects, gainDb: 200 }
      })
    ).toBeNull();
    expect(
      parseGlobalMediaPreferences({
        ...p,
        effects: { ...p.effects, bands: [] }
      })
    ).toBeNull();
  });
  test('enforces schema version, file profile count, and device name bounds', () => {
    const p = createDefaultGlobalMediaPreferences();
    expect(parseGlobalMediaPreferences({ ...p, version: 3 })).toBeNull();
    expect(
      parseGlobalMediaPreferences({
        ...p,
        profiles: Array(51).fill(VOCAL_PRESETS[0])
      })
    ).toBeNull();
    expect(
      parseGlobalMediaPreferences({
        ...p,
        preferredDevices: { ...p.preferredDevices, microphone: 'x'.repeat(513) }
      })
    ).toBeNull();
    expect(
      parseGlobalMediaPreferences({
        ...p,
        preferredDevices: { ...p.preferredDevices, microphone: 'abc\nxyz' }
      })
    ).toBeNull();
  });
  test('only explicitly approved servers read active configuration, never the saved library', () => {
    const p = createDefaultGlobalMediaPreferences();
    p.profiles = [VOCAL_PRESETS[0]!];
    p.preferredDevices.microphone = 'USB microphone';
    expect(sharedMediaForServer(p, ['a'], 'b', true)).toBeNull();
    expect(sharedMediaForServer(p, undefined, 'a', true)).toBeNull();
    expect(sharedMediaForServer(undefined, ['a'], 'a', true)).toBeNull();
    const restricted = sharedMediaForServer(p, ['a'], 'a', false);
    expect(restricted?.preferredDevices.microphone).toBeNull();
    const allowed = sharedMediaForServer(p, ['a'], 'a', true);
    expect(allowed?.preferredDevices.microphone).toBe('USB microphone');
    expect(allowed).not.toHaveProperty('profiles');
    expect(parseSharedMediaPreferences(allowed)).toEqual(allowed!);
    expect(parseSharedMediaPreferences(p)).toBeNull();
  });
  test('maps device names only when the permitted origin has a unique exact match', () => {
    const list = [
      { deviceId: 'default', label: 'USB mic' },
      { deviceId: 'id-2', label: 'USB mic' }
    ];
    expect(resolvePreferredDevice(null, 'local', list)).toBe('local');
    expect(resolvePreferredDevice('', 'local', list)).toBe('default');
    expect(resolvePreferredDevice('USB mic', 'local', list)).toBe('id-2');
    expect(
      resolvePreferredDevice('USB mic', 'local', [
        ...list,
        { deviceId: 'id-3', label: 'USB mic' }
      ])
    ).toBe('local');
    expect(resolvePreferredDevice('missing', 'local', list)).toBe('local');
    expect(
      resolvePreferredDevice('USB mic', 'local', [
        { deviceId: 'id-1', label: '' }
      ])
    ).toBe('local');
  });
});

describe('desktop-wide media defaults', () => {
  test('preserves the original version 1 wire keys and migrates values on a new client', () => {
    const prefs = createDefaultGlobalMediaPreferences();
    prefs.effects.gainDb = 4;
    prefs.effects.deEsserDb = 6;
    prefs.effects.adaptiveGain = true;
    const current = desktopMediaForServer(prefs, true);
    const legacy = legacyDesktopMediaPreferences(current);
    expect(legacy.version).toBe(1);
    expect(legacy.effects).not.toHaveProperty('deEsserDb');
    expect(legacy.effects).not.toHaveProperty('adaptiveGain');
    expect(parseSharedMediaPreferences(legacy)?.effects).toEqual({
      ...prefs.effects,
      deEsserDb: 0,
      adaptiveGain: false
    });
    expect(parseSharedMediaPreferences(current)).toEqual(current);
  });
  test('legacy per-server choices migrate to OS defaults without losing explicit names', () => {
    const p = createDefaultGlobalMediaPreferences();
    p.preferredDevices = {
      microphone: null,
      playback: 'USB DAC',
      webcam: null
    };
    expect(normalizeDesktopMedia(p).preferredDevices).toEqual({
      microphone: '',
      playback: 'USB DAC',
      webcam: ''
    });
  });
  test('all compatible clients get settings; unapproved origins receive no names or saved profiles', () => {
    const p = createDefaultGlobalMediaPreferences();
    p.preferredDevices.microphone = 'USB mic';
    p.effects.gainDb = 4;
    p.profiles = [VOCAL_PRESETS[0]!];
    expect(desktopMediaForServer(p, false).effects.gainDb).toBe(0);
    expect(desktopMediaForServer(p, true).effects.gainDb).toBe(4);
    expect(desktopMediaForServer(p, true).preferredDevices.microphone).toBe(
      'USB mic'
    );
    expect(desktopMediaForServer(p, false).preferredDevices.microphone).toBe(
      ''
    );
    expect(desktopMediaForServer(p, true)).not.toHaveProperty('profiles');
    expect(
      parseSharedMediaPreferences(desktopMediaForServer(undefined, true))
    ).not.toBeNull();
  });
  test('missing or ambiguous device names use system default, not a server-specific choice', () => {
    expect(
      resolveDesktopPreferredDevice('USB mic', [
        { deviceId: 'id-2', label: 'USB mic' }
      ])
    ).toBe('id-2');
    expect(
      resolveDesktopPreferredDevice('USB mic', [
        { deviceId: 'id-2', label: 'USB mic' },
        { deviceId: 'id-3', label: 'USB mic' }
      ])
    ).toBe('default');
    expect(resolveDesktopPreferredDevice('missing', [])).toBe('default');
  });
});

describe('microphone EQ bindings', () => {
  test('applies only the selected microphone profile with permission and one exact match', () => {
    const preferences = createDefaultGlobalMediaPreferences();
    const [profile] = VOCAL_PRESETS;
    preferences.profiles = [profile!];
    preferences.preferredDevices.microphone = 'USB mic';
    preferences.microphoneEqBindings = [
      { deviceLabel: 'USB mic', profileName: profile!.name }
    ];
    preferences.effects.gainDb = 4;
    preferences.effects.deEsserDb = 8;
    expect(parseGlobalMediaPreferences(preferences)).toEqual(preferences);

    const effective = desktopMediaForServer(preferences, true, [
      'USB mic',
      'Other mic'
    ]);
    expect(effective.effects.eqEnabled).toBe(true);
    expect(effective.effects.bands).toEqual(profile!.bands);
    expect(effective.effects.gainDb).toBe(4);
    expect(effective.effects.deEsserDb).toBe(8);
    expect(effective).not.toHaveProperty('profiles');
    expect(effective).not.toHaveProperty('microphoneEqBindings');
    expect(
      desktopMediaForServer(preferences, false, ['USB mic']).effects.eqEnabled
    ).toBe(false);
    expect(
      desktopMediaForServer(preferences, true, ['USB mic', 'USB mic']).effects
    ).toEqual(preferences.effects);
    expect(
      desktopMediaForServer(preferences, true, ['USB Mic']).effects
    ).toEqual(preferences.effects);

    preferences.profiles = [];
    expect(
      desktopMediaForServer(preferences, true, ['USB mic']).effects
    ).toEqual(preferences.effects);
  });

  test('rejects duplicate device bindings and undeclared fields', () => {
    const preferences = createDefaultGlobalMediaPreferences();
    const binding = { deviceLabel: 'USB mic', profileName: 'Broadcast' };
    expect(
      parseGlobalMediaPreferences({
        ...preferences,
        microphoneEqBindings: [binding, binding]
      })
    ).toBeNull();
    expect(
      parseGlobalMediaPreferences({
        ...preferences,
        microphoneEqBindings: [{ ...binding, deviceId: 'private' }]
      })
    ).toBeNull();
  });
});
