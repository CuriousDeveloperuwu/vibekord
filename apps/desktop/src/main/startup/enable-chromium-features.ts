import { app } from 'electron';
import { readStore } from '../servers/server-store';

// Linux-only VA-API experiments; keep Chromium's driver safety checks intact.
const HARDWARE_VIDEO_CODECS = [
  'AcceleratedVideoEncoder',
  'AcceleratedVideoDecoder',
  'AcceleratedVideoDecodeLinuxGL',
  'AcceleratedVideoDecodeLinuxZeroCopyGL'
];

// Chromium blocks VA-API on NVIDIA because its driver is unofficial, so this is opt-in.
const NVIDIA_VIDEO_DECODING = 'VaapiOnNvidiaGPUs';

const enableChromiumFeatures = (storePath: string) => {
  if (process.platform !== 'linux') return;

  const userValue = app.commandLine.getSwitchValue('enable-features');
  const userFeatures = userValue.split(',').filter(Boolean);
  const disabledFeatures = new Set(
    app.commandLine.getSwitchValue('disable-features').split(',')
  );
  const features = new Set(userFeatures);

  const { settings } = readStore(storePath);
  const wanted = settings.nvidiaDecoding
    ? [...HARDWARE_VIDEO_CODECS, NVIDIA_VIDEO_DECODING]
    : HARDWARE_VIDEO_CODECS;

  for (const feature of wanted) {
    if (!disabledFeatures.has(feature)) features.add(feature);
  }

  app.commandLine.appendSwitch('enable-features', [...features].join(','));
};

export { enableChromiumFeatures };
