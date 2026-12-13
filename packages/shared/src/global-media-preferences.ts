import { type TEqProfile, validateProfile } from './vocal-eq';
import {
  createDefaultVoiceEffects,
  normalizeVoiceEffects,
  type TVoiceEffects
} from './voice-effects-config';

// A server page is not the desktop shell. This explicit allowlist must not grow to
// include credentials, user/server IDs, hotkeys, origin-local device IDs or storage.
export const GLOBAL_RESOLUTIONS = [
  '144p',
  '240p',
  '360p',
  '480p',
  '720p',
  '1080p',
  '1440p',
  '2160p'
] as const;
export const GLOBAL_CODECS = [
  'auto',
  'video/VP8',
  'video/VP9',
  'video/H264',
  'video/H264-high',
  'video/AV1'
] as const;
export const GLOBAL_NOISE_MODES = [
  'none',
  'standard',
  'rnnoise',
  'deepfilternet'
] as const;
export const GLOBAL_CURSORS = ['always', 'motion', 'never'] as const;
export const GLOBAL_CONTENT_HINTS = ['detail', 'motion'] as const;
export type TGlobalDeviceSettings = {
  noiseSuppression: (typeof GLOBAL_NOISE_MODES)[number];
  echoCancellation: boolean;
  autoGainControl: boolean;
  noiseGateEnabled: boolean;
  noiseGateThresholdDb: number;
  webcamResolution: (typeof GLOBAL_RESOLUTIONS)[number];
  webcamFramerate: number;
  mirrorOwnVideo: boolean;
  screenResolution: (typeof GLOBAL_RESOLUTIONS)[number];
  screenFramerate: number;
  screenCodec: (typeof GLOBAL_CODECS)[number];
  screenBitrate: number;
  screenCursor: (typeof GLOBAL_CURSORS)[number];
  screenContentHint: (typeof GLOBAL_CONTENT_HINTS)[number];
  shareSystemAudio: boolean;
  restrictOwnAudio: boolean;
  suppressLocalAudioPlayback: boolean;
};
// null = per-origin choice, empty string = OS default, other = exact hardware label.
// Chromium's deviceId/groupId are salted per origin/session and must never be copied.
export type TPreferredDevices = {
  microphone: string | null;
  playback: string | null;
  webcam: string | null;
};
export type TSharedMediaPreferences = {
  version: 1 | 2;
  devices: TGlobalDeviceSettings;
  preferredDevices: TPreferredDevices;
  effects: TVoiceEffects;
};
type TMicrophoneEqBinding = { deviceLabel: string; profileName: string };
export const GLOBAL_MEDIA_SETTINGS_VERSION = 2;
export type TGlobalMediaPreferences = Omit<
  TSharedMediaPreferences,
  'version'
> & {
  version: typeof GLOBAL_MEDIA_SETTINGS_VERSION;
  profiles: TEqProfile[];
  microphoneEqBindings: TMicrophoneEqBinding[];
};
export const GLOBAL_MEDIA_FILE_LIMIT = 256 * 1024;
export const createDefaultGlobalMediaPreferences = (
  bitrate = 6000
): TGlobalMediaPreferences => ({
  version: GLOBAL_MEDIA_SETTINGS_VERSION,
  devices: {
    noiseSuppression: 'deepfilternet',
    echoCancellation: true,
    autoGainControl: true,
    noiseGateEnabled: false,
    noiseGateThresholdDb: -48,
    webcamResolution: '720p',
    webcamFramerate: 30,
    mirrorOwnVideo: false,
    screenResolution: '720p',
    screenFramerate: 30,
    screenCodec: 'video/H264',
    screenBitrate: bitrate,
    screenCursor: 'always',
    screenContentHint: 'detail',
    shareSystemAudio: true,
    restrictOwnAudio: true,
    suppressLocalAudioPlayback: false
  },
  preferredDevices: { microphone: '', playback: '', webcam: '' },
  effects: createDefaultVoiceEffects(),
  profiles: [],
  microphoneEqBindings: []
});
const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const exactKeys = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key));
const inList = (value: unknown, list: readonly string[]) =>
  typeof value === 'string' && list.includes(value);
const inRange = (value: unknown, min: number, max: number) =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max;
const booleanKeys = [
  'echoCancellation',
  'autoGainControl',
  'noiseGateEnabled',
  'mirrorOwnVideo',
  'shareSystemAudio',
  'restrictOwnAudio',
  'suppressLocalAudioPlayback'
] as const;
export const parseGlobalDeviceSettings = (
  value: unknown
): TGlobalDeviceSettings | null => {
  const d = object(value);
  if (
    !d ||
    !exactKeys(d, Object.keys(createDefaultGlobalMediaPreferences().devices)) ||
    !booleanKeys.every((key) => typeof d[key] === 'boolean') ||
    !inList(d.noiseSuppression, GLOBAL_NOISE_MODES) ||
    !inList(d.webcamResolution, GLOBAL_RESOLUTIONS) ||
    !inList(d.screenResolution, GLOBAL_RESOLUTIONS) ||
    !inList(d.screenCodec, GLOBAL_CODECS) ||
    !inList(d.screenCursor, GLOBAL_CURSORS) ||
    !inList(d.screenContentHint, GLOBAL_CONTENT_HINTS) ||
    !inRange(d.noiseGateThresholdDb, -70, 0) ||
    !inRange(d.webcamFramerate, 1, 240) ||
    !Number.isInteger(d.webcamFramerate) ||
    !inRange(d.screenFramerate, 1, 240) ||
    !Number.isInteger(d.screenFramerate) ||
    !inRange(d.screenBitrate, 1, 1000000) ||
    !Number.isInteger(d.screenBitrate)
  )
    return null;
  return { ...d } as TGlobalDeviceSettings;
};
// Select known keys on migration rather than copying all of TDeviceSettings.
export const pickGlobalDeviceSettings = (
  value: Record<string, unknown>
): TGlobalDeviceSettings | null => {
  const d = Object.fromEntries(
    Object.keys(createDefaultGlobalMediaPreferences().devices).map((key) => [
      key,
      value[key]
    ])
  );
  if (d.noiseSuppression === 'dtln') d.noiseSuppression = 'deepfilternet';
  return parseGlobalDeviceSettings(d);
};
const parsePreferredDevices = (value: unknown): TPreferredDevices | null => {
  const d = object(value);
  if (
    !d ||
    !exactKeys(d, ['microphone', 'playback', 'webcam']) ||
    !Object.values(d).every(
      (v) =>
        v === null ||
        (typeof v === 'string' && v.length <= 512 && !/[\u0000-\u001f]/.test(v))
    )
  )
    return null;
  return { ...d } as TPreferredDevices;
};
const parseEffects = (
  value: unknown,
  legacy: boolean
): TVoiceEffects | null => {
  const v = object(value);
  if (!v) return null;
  const defaults = createDefaultVoiceEffects();
  // older version-1 backups predate these optional controls
  const fields: Record<string, unknown> = legacy
    ? {
        deEsserDb: defaults.deEsserDb,
        adaptiveGain: defaults.adaptiveGain,
        ...v
      }
    : v;
  if (
    !exactKeys(fields, Object.keys(defaults)) ||
    !Array.isArray(v.bands) ||
    v.bands.length !== 10
  )
    return null;
  const next = normalizeVoiceEffects(fields);
  // Reject out-of-range, missing, non-finite, or additional fields instead of silently
  // accepting a corrupted import. Order of JSON object keys is immaterial.
  for (const [key, expected] of Object.entries(next)) {
    if (key === 'bands') continue;
    if (fields[key] !== expected) return null;
  }
  for (const [i, expected] of next.bands.entries()) {
    const band = object(v.bands[i]);
    if (
      !band ||
      !exactKeys(band, Object.keys(expected)) ||
      Object.entries(expected).some(([key, n]) => band[key] !== n)
    )
      return null;
  }
  return next;
};
export const parseSharedMediaPreferences = (
  value: unknown
): TSharedMediaPreferences | null => {
  const v = object(value);
  if (
    !v ||
    (v.version !== 1 && v.version !== 2) ||
    !exactKeys(v, ['version', 'devices', 'preferredDevices', 'effects'])
  )
    return null;
  const rawDevices = object(v.devices);
  const devices = parseGlobalDeviceSettings(
    v.version === 1 && rawDevices?.noiseSuppression === 'dtln'
      ? { ...rawDevices, noiseSuppression: 'deepfilternet' }
      : rawDevices
  );
  const preferredDevices = parsePreferredDevices(v.preferredDevices);
  const effects = parseEffects(v.effects, v.version === 1);
  return devices && preferredDevices && effects
    ? { version: v.version, devices, preferredDevices, effects }
    : null;
};
export const parseGlobalMediaPreferences = (
  value: unknown
): TGlobalMediaPreferences | null => {
  const v = object(value);
  if (!v) return null;
  const { microphoneEqBindings, ...versionOne } = v;
  if (
    !exactKeys(versionOne, [
      'version',
      'devices',
      'preferredDevices',
      'effects',
      'profiles'
    ])
  )
    return null;
  const { profiles, ...shared } = versionOne;
  if (!Array.isArray(profiles) || profiles.length > 50) return null;
  const parsed = parseSharedMediaPreferences(shared);
  if (!parsed) return null;
  const bindings = parseMicrophoneEqBindings(
    parsed.version === 1 && microphoneEqBindings === undefined
      ? []
      : microphoneEqBindings
  );
  if (!bindings) return null;
  try {
    const validated = profiles.map(validateProfile);
    // Profile validation may pad filters; preserve only canonical validated data.
    return {
      ...parsed,
      version: GLOBAL_MEDIA_SETTINGS_VERSION,
      profiles: validated,
      microphoneEqBindings: bindings
    };
  } catch {
    return null;
  }
};
const parseMicrophoneEqBindings = (
  value: unknown
): TMicrophoneEqBinding[] | null => {
  if (!Array.isArray(value) || value.length > 50) return null;
  const bindings: TMicrophoneEqBinding[] = [];
  const labels = new Set<string>();
  for (const entry of value) {
    const binding = object(entry);
    if (!binding || !exactKeys(binding, ['deviceLabel', 'profileName']))
      return null;
    const { deviceLabel, profileName } = binding;
    if (
      typeof deviceLabel !== 'string' ||
      !deviceLabel.trim() ||
      deviceLabel.length > 512 ||
      /[\u0000-\u001f]/.test(deviceLabel) ||
      labels.has(deviceLabel) ||
      typeof profileName !== 'string' ||
      !profileName.trim() ||
      profileName.length > 80
    )
      return null;
    labels.add(deviceLabel);
    bindings.push({ deviceLabel, profileName });
  }
  return bindings;
};

export const resolveMicrophoneEqProfile = (
  prefs: TGlobalMediaPreferences,
  availableLabels: readonly string[]
): TEqProfile | undefined => {
  const selected = prefs.preferredDevices.microphone;
  if (
    !selected ||
    availableLabels.filter((label) => label === selected).length !== 1
  )
    return;
  const binding = prefs.microphoneEqBindings.find(
    ({ deviceLabel }) => deviceLabel === selected
  );
  if (!binding) return;
  const matches = prefs.profiles.filter(
    ({ name }) => name === binding.profileName
  );
  if (matches.length === 1) return matches[0];
};
export const sharedMediaForServer = (
  prefs: TGlobalMediaPreferences | undefined,
  allowedIds: readonly string[] | undefined,
  id: string,
  mediaAllowed: boolean
): TSharedMediaPreferences | null => {
  if (!prefs || !allowedIds?.includes(id)) return null;
  return {
    version: 2,
    devices: prefs.devices,
    effects: prefs.effects,
    preferredDevices: mediaAllowed
      ? prefs.preferredDevices
      : { microphone: null, playback: null, webcam: null }
  };
};
export const resolvePreferredDevice = (
  preference: string | null,
  local: string | undefined,
  available: readonly ({ deviceId: string; label: string } | undefined)[]
): string | undefined => {
  if (preference === null) return local;
  if (preference === '') return 'default';
  const matches = available.filter(
    (d) =>
      d &&
      !!d.deviceId &&
      d.deviceId !== 'default' &&
      d.deviceId !== 'communications' &&
      d.label === preference
  );
  return matches.length === 1 ? matches[0]?.deviceId : local;
};

// Desktop settings are global. Old null (per-server) preferences migrate to
// the OS default; never send an origin-salted device ID to another origin.
export const normalizeDesktopMedia = (
  prefs: TGlobalMediaPreferences
): TGlobalMediaPreferences => ({
  ...prefs,
  preferredDevices: {
    microphone: prefs.preferredDevices.microphone ?? '',
    playback: prefs.preferredDevices.playback ?? '',
    webcam: prefs.preferredDevices.webcam ?? ''
  }
});
export const desktopMediaForServer = (
  prefs: TGlobalMediaPreferences | undefined,
  mediaAllowed: boolean,
  availableMicrophones: readonly string[] = []
): TSharedMediaPreferences => {
  const normalized = normalizeDesktopMedia(
    (mediaAllowed ? prefs : undefined) ?? createDefaultGlobalMediaPreferences()
  );
  const profile = resolveMicrophoneEqProfile(normalized, availableMicrophones);
  const effects = profile
    ? {
        ...normalized.effects,
        eqEnabled: true,
        bands: profile.bands,
        preampDb: profile.preampDb,
        autoHeadroom: profile.autoHeadroom
      }
    : normalized.effects;
  // Before media permission use generic defaults, not personal DSP preferences
  // or hardware labels. Never expose the saved profile library or raw IDs.
  return {
    version: 2,
    devices: normalized.devices,
    effects,
    preferredDevices: mediaAllowed
      ? normalized.preferredDevices
      : { microphone: '', playback: '', webcam: '' }
  };
};
export const legacyDesktopMediaPreferences = (
  preferences: TSharedMediaPreferences
) => {
  const {
    adaptiveGain: _adaptiveGain,
    deEsserDb: _deEsserDb,
    ...effects
  } = preferences.effects;
  return { ...preferences, version: 1 as const, effects };
};
export type TDesktopMediaPreferencesPayload =
  TSharedMediaPreferences | ReturnType<typeof legacyDesktopMediaPreferences>;
export const resolveDesktopPreferredDevice = (
  preference: string | null,
  available: readonly ({ deviceId: string; label: string } | undefined)[]
): string =>
  resolvePreferredDevice(preference ?? '', 'default', available) ?? 'default';
