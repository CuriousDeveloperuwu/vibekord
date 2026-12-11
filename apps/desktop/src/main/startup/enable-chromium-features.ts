import { app } from 'electron';

// Linux-only VA-API experiments; keep Chromium's driver safety checks intact.
const HARDWARE_VIDEO_CODECS = [
  'AcceleratedVideoEncoder',
  'AcceleratedVideoDecoder',
  'AcceleratedVideoDecodeLinuxGL',
  'AcceleratedVideoDecodeLinuxZeroCopyGL'
];

const enableChromiumFeatures = () => {
  if (process.platform !== 'linux') return;

  const userValue = app.commandLine.getSwitchValue('enable-features');
  const userFeatures = userValue.split(',').filter(Boolean);
  const disabledFeatures = new Set(
    app.commandLine.getSwitchValue('disable-features').split(',')
  );
  const features = new Set(userFeatures);

  for (const feature of HARDWARE_VIDEO_CODECS) {
    if (!disabledFeatures.has(feature)) features.add(feature);
  }

  app.commandLine.appendSwitch('enable-features', [...features].join(','));
};

export { enableChromiumFeatures };
