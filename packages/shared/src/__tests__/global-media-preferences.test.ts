import { describe, expect, test } from 'bun:test';
import { createDefaultGlobalMediaPreferences, parseGlobalMediaPreferences, parseSharedMediaPreferences, pickGlobalDeviceSettings, resolvePreferredDevice, sharedMediaForServer } from '../global-media-preferences';
import { VOCAL_PRESETS } from '../vocal-eq';
import { desktopMediaForServer, normalizeDesktopMedia, resolveDesktopPreferredDevice } from '../global-media-preferences';

describe('global media preferences', () => {
  test('round trips a full configuration including saved vocal profiles', () => {
    const p = createDefaultGlobalMediaPreferences();
    p.profiles = [VOCAL_PRESETS[0]!];
    p.preferredDevices.microphone = 'USB microphone';
    p.effects.eqEnabled = true;
    expect(parseGlobalMediaPreferences(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
  test('does not expose local device IDs or unrelated data during migration', () => {
    const p = createDefaultGlobalMediaPreferences();
    expect(pickGlobalDeviceSettings({ ...p.devices, microphoneId: 'private-id', serverToken: 'secret' })).toEqual(p.devices);
    expect(parseGlobalMediaPreferences({ ...p, devices: { ...p.devices, microphoneId: 'private-id' } })).toBeNull();
    expect(parseGlobalMediaPreferences({ ...p, credentials: 'secret' })).toBeNull();
  });
  test('rejects invalid numbers and modes instead of resetting them silently', () => {
    const p = createDefaultGlobalMediaPreferences();
    expect(parseGlobalMediaPreferences({ ...p, devices: { ...p.devices, screenFramerate: Infinity } })).toBeNull();
    expect(parseGlobalMediaPreferences({ ...p, devices: { ...p.devices, noiseSuppression: 'bogus' } })).toBeNull();
    expect(parseGlobalMediaPreferences({ ...p, effects: { ...p.effects, gainDb: 200 } })).toBeNull();
    expect(parseGlobalMediaPreferences({ ...p, effects: { ...p.effects, bands: [] } })).toBeNull();
  });
  test('enforces schema version, file profile count, and device name bounds', () => {
    const p = createDefaultGlobalMediaPreferences();
    expect(parseGlobalMediaPreferences({ ...p, version: 2 })).toBeNull();
    expect(parseGlobalMediaPreferences({ ...p, profiles: Array(51).fill(VOCAL_PRESETS[0]) })).toBeNull();
    expect(parseGlobalMediaPreferences({ ...p, preferredDevices: { ...p.preferredDevices, microphone: 'x'.repeat(513) } })).toBeNull();
    expect(parseGlobalMediaPreferences({ ...p, preferredDevices: { ...p.preferredDevices, microphone: 'abc\nxyz' } })).toBeNull();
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
    const list = [{ deviceId: 'default', label: 'USB mic' }, { deviceId: 'id-2', label: 'USB mic' }];
    expect(resolvePreferredDevice(null, 'local', list)).toBe('local');
    expect(resolvePreferredDevice('', 'local', list)).toBe('default');
    expect(resolvePreferredDevice('USB mic', 'local', list)).toBe('id-2');
    expect(resolvePreferredDevice('USB mic', 'local', [...list, { deviceId: 'id-3', label: 'USB mic' }])).toBe('local');
    expect(resolvePreferredDevice('missing', 'local', list)).toBe('local');
    expect(resolvePreferredDevice('USB mic', 'local', [{ deviceId: 'id-1', label: '' }])).toBe('local');
  });
});

describe('desktop-wide media defaults', () => {
  test('legacy per-server choices migrate to OS defaults without losing explicit names', () => {
    const p = createDefaultGlobalMediaPreferences();
    p.preferredDevices = { microphone: null, playback: 'USB DAC', webcam: null };
    expect(normalizeDesktopMedia(p).preferredDevices).toEqual({ microphone: '', playback: 'USB DAC', webcam: '' });
  });
  test('all compatible clients get settings; unapproved origins receive no names or saved profiles', () => {
    const p = createDefaultGlobalMediaPreferences();
    p.preferredDevices.microphone = 'USB mic';
    p.effects.gainDb = 4;
    p.profiles = [VOCAL_PRESETS[0]!];
    expect(desktopMediaForServer(p, false).effects.gainDb).toBe(0);
    expect(desktopMediaForServer(p, true).effects.gainDb).toBe(4);
    expect(desktopMediaForServer(p, true).preferredDevices.microphone).toBe('USB mic');
    expect(desktopMediaForServer(p, false).preferredDevices.microphone).toBe('');
    expect(desktopMediaForServer(p, true)).not.toHaveProperty('profiles');
    expect(parseSharedMediaPreferences(desktopMediaForServer(undefined, true))).not.toBeNull();
  });
  test('missing or ambiguous device names use system default, not a server-specific choice', () => {
    expect(resolveDesktopPreferredDevice('USB mic', [{ deviceId: 'id-2', label: 'USB mic' }])).toBe('id-2');
    expect(resolveDesktopPreferredDevice('USB mic', [{ deviceId: 'id-2', label: 'USB mic' }, { deviceId: 'id-3', label: 'USB mic' }])).toBe('default');
    expect(resolveDesktopPreferredDevice('missing', [])).toBe('default');
  });
});
