import {
  diagnosticLevels,
  parseGlobalMediaPreferences,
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
  captureAllAudioOutputs: z.boolean(),
  gpuEncoding: z.boolean(),
  screenShareEngine: z.enum(['chromium', 'obs']).optional(),
  nativeEncoderBackend: z.enum(NATIVE_ENCODER_SELECTIONS).optional(),
  spellcheck: z.boolean(),
  diagnosticLogLevel: z.enum(diagnosticLevels).optional(),
  globalMedia: z
    .custom<TGlobalMediaPreferences>(
      (value) => parseGlobalMediaPreferences(value) !== null
    )
    .transform((value) => parseGlobalMediaPreferences(value)!)
    .optional(),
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
  spellcheck: true
};

export { DEFAULT_SETTINGS, desktopSettingsSchema };
export type { TDesktopSettings };
