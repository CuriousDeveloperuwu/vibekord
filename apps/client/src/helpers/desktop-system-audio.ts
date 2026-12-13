import { voiceLogger } from './browser-logger';
import { getDesktopApi } from './desktop-api';
import { sleep } from './sleep';

// from https://github.com/Vencord/venmic
const VIRTUAL_MIC_LABEL = 'vencord-screen-share';

const DEVICE_POLL_ATTEMPTS = 20;
const DEVICE_POLL_INTERVAL_MS = 100;

const findVirtualMicId = async () => {
  for (let attempt = 0; attempt < DEVICE_POLL_ATTEMPTS; attempt++) {
    const devices = await navigator.mediaDevices.enumerateDevices();

    const virtualMic = devices.find(
      ({ kind, label }) => kind === 'audioinput' && label === VIRTUAL_MIC_LABEL
    );

    if (virtualMic) {
      voiceLogger.info('screen audio: found virtual microphone');

      return virtualMic.deviceId;
    }

    await sleep(DEVICE_POLL_INTERVAL_MS);
  }

  return undefined;
};

const getDesktopSystemAudioTrack = async () => {
  const desktopApi = getDesktopApi();

  if (!desktopApi) {
    return undefined;
  }

  let needsCleanup = false;
  try {
    needsCleanup = await desktopApi.startSystemAudio();
    if (!needsCleanup) return undefined;

    const deviceId = await findVirtualMicId();
    if (!deviceId) {
      voiceLogger.warn('screen audio: virtual microphone never appeared');
      return undefined;
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: { exact: deviceId },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 2,
        sampleRate: 48000
      }
    });
    const candidate = stream
      .getAudioTracks()
      .find((item) => item.readyState === 'live');
    // Do not retain unexpected or ended tracks from a failed device request.
    for (const item of stream.getTracks()) {
      if (item !== candidate) item.stop();
    }
    if (candidate) needsCleanup = false;
    return candidate;
  } catch {
    voiceLogger.warn('screen audio: system audio capture failed');
    return undefined;
  } finally {
    if (needsCleanup) {
      try {
        await desktopApi.stopSystemAudio();
      } catch {
        voiceLogger.warn('screen audio: stopping system audio failed');
      }
    }
  }
};

const stopDesktopSystemAudio = () => {
  const desktopApi = getDesktopApi();

  if (!desktopApi) {
    return;
  }

  desktopApi.stopSystemAudio().catch((error) => {
    voiceLogger.error('screen audio: stopping system audio failed', error);
  });
};

export { getDesktopSystemAudioTrack, stopDesktopSystemAudio };
