import type { TDeviceSettings } from '@/types';
import type {
  TNativeCaptureCodec,
  TNativeCaptureProfile
} from '@sharkord/shared';

type TNativeShareOptions = {
  profile: TNativeCaptureProfile;
  codec: TNativeCaptureCodec;
  bitrate: number;
  audio: string;
};

type TScreenShareChoice =
  | { engine: 'chromium'; settings: TDeviceSettings }
  | ({ engine: 'obs' } & TNativeShareOptions);

export type { TNativeShareOptions, TScreenShareChoice };
