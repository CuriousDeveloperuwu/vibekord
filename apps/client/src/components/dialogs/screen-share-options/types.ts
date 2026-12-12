import type { TDeviceSettings } from '@/types';
import type {
  TNativeCaptureCodec,
  TNativeCaptureSettingsProfile
} from '@sharkord/shared';

type TNativeShareOptions = {
  settings: TDeviceSettings;
  profile: TNativeCaptureSettingsProfile;
  codec: TNativeCaptureCodec;
  bitrate: number;
  audio: string;
};

type TScreenShareChoice =
  | { engine: 'chromium'; settings: TDeviceSettings }
  | ({ engine: 'obs' } & TNativeShareOptions);

export type { TNativeShareOptions, TScreenShareChoice };
