import {
  diagnosticLevels,
  parseClientPreferences,
  parseGlobalMediaPreferences,
  type TClientPreferences,
  type TGlobalMediaPreferences
} from '@sharkord/shared';
import { z } from 'zod';
import { NATIVE_ENCODER_SELECTIONS } from './native-encoder';

// no .default() here: zod 4 applies defaults inside .partial() too, which would turn every
// settings patch into a reset of the keys it left out
const desktopSettingsSchema = z.strictObject({
  connectAllOnStartup: z.boolean(),
  throttleHiddenServers: z.boolean(),
  autoStart: z.boolean(),
  closeToTray: z.boolean(),
  startToTray: z.boolean(),
  dynamicTrayIcon: z.boolean(),
  autoUpdate: z.boolean(),
  receiveReleaseCandidates: z.boolean().optional(),
  captureAllAudioOutputs: z.boolean(),
  gpuEncoding: z.boolean(),
  nvidiaDecoding: z.boolean().optional(),
  screenShareEngine: z.enum(['chromium', 'obs']).optional(),
  nativeEncoderBackend: z.enum(NATIVE_ENCODER_SELECTIONS).optional(),
  spellcheck: z.boolean(),
  bundledClient: z.boolean(),
  diagnosticLogLevel: z.enum(diagnosticLevels).optional(),
  globalMedia: z
    .custom<TGlobalMediaPreferences>(
      (value) => parseGlobalMediaPreferences(value) !== null
    )
    .transform((value) => parseGlobalMediaPreferences(value)!)
    .optional(),
  clientPreferences: z
    .custom<TClientPreferences>()
    .transform(parseClientPreferences)
    .optional(),
  // false until a server handed over the settings it was used with
  clientPreferencesSeeded: z.boolean().optional(),
  globalMediaServerIds: z.array(z.string().min(1).max(200)).max(1000).optional()
});

type TDesktopSettings = z.infer<typeof desktopSettingsSchema>;

const DEFAULT_SETTINGS: TDesktopSettings = {
  connectAllOnStartup: false,
  throttleHiddenServers: true,
  autoStart: false,
  closeToTray: true,
  startToTray: false,
  dynamicTrayIcon: true,
  autoUpdate: true,
  captureAllAudioOutputs: false,
  gpuEncoding: true,
  spellcheck: true,
  bundledClient: true
};

// release assets and installed desktop versions use the stable and rc.N forms
const DESKTOP_VERSION =
  /^(0|[1-9][0-9]{0,11})\.(0|[1-9][0-9]{0,11})\.(0|[1-9][0-9]{0,11})(?:-rc\.([1-9][0-9]{0,11}))?$/;

const receivesReleaseCandidates = (
  version: string,
  preference: boolean | undefined
) => {
  const match = DESKTOP_VERSION.exec(version);

  return preference ?? Boolean(match?.[4]);
};

export {
  DEFAULT_SETTINGS,
  DESKTOP_VERSION,
  desktopSettingsSchema,
  receivesReleaseCandidates
};
export type { TDesktopSettings };
