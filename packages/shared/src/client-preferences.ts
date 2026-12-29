import { SUPPORTED_LOCALES } from './statics/supported-locales';
import { THEME_PRESETS } from './theme-presets';

// Personal settings that apply on every server. Anything that names a server, a
// user, a channel or a device, and every credential, has to stay out of here:
// each connected server and its plugins can read these values.
export type TClientPreferences = Record<string, string>;
export type TClientPreferencesPatch = Record<string, string | null>;

type TPreferenceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const THEME_PREFERENCE = 'vibekord-theme';
export const LANGUAGE_PREFERENCE = 'sharkord-language';
export const MIC_MODE_PREFERENCE = 'sharkord-mic-mode';
export const MEDIA_EXTRAS_PREFERENCE = 'vibekord-media-extras';
export const CLIPS_PREFERENCE = 'vibekord-clips';

const HOTKEY_BINDINGS = 'sharkord-hotkey-bindings';
const DEVICES_STORAGE = 'sharkord-devices-settings';
const VOICE_PREFERENCES_STORAGE = 'vibekord-local-voice-preferences-v1';

const SWITCHES = [
  'sharkord-auto-join-last-channel',
  'sharkord-voice-chat-follows-voice',
  'sharkord-close-voice-chat-on-leave',
  'sharkord-freeze-animated-avatars',
  'sharkord-auto-load-youtube-embeds',
  'sharkord-always-show-all-embeds',
  'sharkord-disable-embeds',
  'sharkord-convert-ascii-emoji',
  'sharkord-start-on-channel-list',
  'sharkord-pause-new-streams-by-default',
  'sharkord-mute-stream-audio-by-default',
  'sharkord-hotkeys-enabled',
  'sharkord-browser-notifications',
  'sharkord-browser-notifications-for-mentions',
  'sharkord-browser-notifications-for-dms',
  'sharkord-browser-notifications-for-replies',
  'sharkord-notify-plugins',
  'vibekord-notify-public-services',
  'vibekord-notify-private-services',
  'vibekord-prefer-direct-services',
  'sharkord-notification-sounds',
  'sharkord-message-sent-sound',
  'sharkord-hide-non-video-participants',
  'sharkord-hide-paused-streams',
  'sharkord-voice-chat-show-user-banners',
  'sharkord-always-show-voice-controls',
  'sharkord-hide-own-screen-share'
];

const MAX_BINDINGS = 200;
const MAX_BINDINGS_LENGTH = 32 * 1024;
const MAX_VALUE_LENGTH = 1024;
export const AUDIO_BITRATES_KBPS = [64, 96, 128, 192, 256, 320];
export const DEGRADATION_PREFERENCES = [
  'auto',
  'balanced',
  'maintain-framerate',
  'maintain-resolution'
] as const;

export type TMediaExtras = {
  stereoInput?: boolean;
  microphoneBitrate?: number;
  screenAudioBitrate?: number;
  screenDegradationPreference?: (typeof DEGRADATION_PREFERENCES)[number];
};

const parseObject = (value: string | null): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(value ?? '');

    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

export const parseMediaExtras = (value: string | null): TMediaExtras => {
  const raw = parseObject(value);
  const extras: TMediaExtras = {};
  const isBitrate = (bitrate: unknown): bitrate is number =>
    AUDIO_BITRATES_KBPS.includes(bitrate as number);
  const degradation = DEGRADATION_PREFERENCES.find(
    (preference) => preference === raw.screenDegradationPreference
  );

  if (typeof raw.stereoInput === 'boolean')
    extras.stereoInput = raw.stereoInput;
  if (isBitrate(raw.microphoneBitrate))
    extras.microphoneBitrate = raw.microphoneBitrate;
  if (isBitrate(raw.screenAudioBitrate))
    extras.screenAudioBitrate = raw.screenAudioBitrate;
  if (degradation) extras.screenDegradationPreference = degradation;

  return extras;
};

const isBindings = (value: string) => {
  if (value.length > MAX_BINDINGS_LENGTH) return false;

  try {
    const parsed: unknown = JSON.parse(value);

    return Array.isArray(parsed) && parsed.length <= MAX_BINDINGS;
  } catch {
    return false;
  }
};

const isOneOf = (options: readonly string[]) => (value: string) =>
  options.includes(value);
const isSwitch = isOneOf(['true', 'false']);

const VALIDATORS = new Map<string, (value: string) => boolean>([
  ...SWITCHES.map((key) => [key, isSwitch] as const),
  [THEME_PREFERENCE, isOneOf(THEME_PRESETS.map(({ id }) => id))],
  [LANGUAGE_PREFERENCE, isOneOf(SUPPORTED_LOCALES)],
  [MIC_MODE_PREFERENCE, isOneOf(['open', 'push-to-talk'])],
  [HOTKEY_BINDINGS, isBindings],
  [
    MEDIA_EXTRAS_PREFERENCE,
    (value) => JSON.stringify(parseMediaExtras(value)) === value
  ],
  [CLIPS_PREFERENCE, isSwitch]
]);

const isValid = (key: string, value: unknown): value is string =>
  typeof value === 'string' &&
  (key === HOTKEY_BINDINGS || value.length <= MAX_VALUE_LENGTH) &&
  (VALIDATORS.get(key)?.(value) ?? false);

const entriesOf = (value: unknown): [string, unknown][] =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.entries(value).slice(0, VALIDATORS.size * 2)
    : [];

export const parseClientPreferences = (value: unknown): TClientPreferences =>
  Object.fromEntries(
    entriesOf(value).filter((entry): entry is [string, string] =>
      isValid(entry[0], entry[1])
    )
  );

export const patchClientPreferences = (
  current: TClientPreferences,
  patch: unknown
): TClientPreferences => {
  const next = { ...current };
  let changed = false;

  for (const [key, value] of entriesOf(patch)) {
    if (value === null && key in next) {
      delete next[key];
      changed = true;
    } else if (isValid(key, value) && next[key] !== value) {
      next[key] = value;
      changed = true;
    }
  }

  return changed ? next : current;
};

// Which preference a write to browser storage belongs to
export const getPreferenceForStorageKey = (storageKey: string) => {
  if (storageKey === DEVICES_STORAGE) return MEDIA_EXTRAS_PREFERENCE;
  if (storageKey === VOICE_PREFERENCES_STORAGE) return CLIPS_PREFERENCE;

  return VALIDATORS.has(storageKey) ? storageKey : undefined;
};

export const readClientPreference = (
  storage: TPreferenceStorage,
  key: string
): string | null => {
  let value = storage.getItem(key);

  if (key === MEDIA_EXTRAS_PREFERENCE) {
    const extras = JSON.stringify(
      parseMediaExtras(storage.getItem(DEVICES_STORAGE))
    );
    value = extras === '{}' ? null : extras;
  }

  if (key === CLIPS_PREFERENCE) {
    const { clippingDisabled } = parseObject(
      storage.getItem(VOICE_PREFERENCES_STORAGE)
    );
    value = clippingDisabled === true ? 'false' : null;
  }

  return isValid(key, value) ? value : null;
};

export const readClientPreferences = (
  storage: TPreferenceStorage
): TClientPreferences =>
  Object.fromEntries(
    [...VALIDATORS.keys()].flatMap((key) => {
      const value = readClientPreference(storage, key);

      return value === null ? [] : [[key, value]];
    })
  );

// A missing preference means the default, also where a server had its own value.
export const writeClientPreferences = (
  storage: TPreferenceStorage,
  preferences: TClientPreferences
) => {
  for (const key of VALIDATORS.keys()) {
    const value = preferences[key];

    if (key === MEDIA_EXTRAS_PREFERENCE) {
      if (value === undefined && !storage.getItem(DEVICES_STORAGE)) continue;

      const devices = parseObject(storage.getItem(DEVICES_STORAGE));

      delete devices.stereoInput;
      delete devices.microphoneBitrate;
      delete devices.screenAudioBitrate;
      delete devices.screenDegradationPreference;
      storage.setItem(
        DEVICES_STORAGE,
        JSON.stringify({ ...devices, ...parseMediaExtras(value ?? null) })
      );
    } else if (key === CLIPS_PREFERENCE) {
      if (value === undefined && !storage.getItem(VOICE_PREFERENCES_STORAGE))
        continue;

      storage.setItem(
        VOICE_PREFERENCES_STORAGE,
        JSON.stringify({
          ...parseObject(storage.getItem(VOICE_PREFERENCES_STORAGE)),
          clippingDisabled: value === 'false'
        })
      );
    } else if (value === undefined) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, value);
    }
  }
};
