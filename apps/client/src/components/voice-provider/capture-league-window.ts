import { getResWidthHeight } from '@/helpers/get-res-with-height';
import type { TDeviceSettings } from '@/types';

// Electron supports an explicit desktopCapturer window ID with its legacy
// getUserMedia desktop constraints. getDisplayMedia cannot target a window ID
// and would require another user gesture/picker. The ID comes only from the
// locally confirmed, scoped League bridge; audio keeps its original consent.
export const captureLeagueWindow = async (
  id: string,
  settings: TDeviceSettings
) => {
  if (!/^window:\d+:0$/.test(id)) throw new Error('Invalid League window ID');
  const { width, height } = getResWidthHeight(settings.screenResolution);
  const constraints = {
    mandatory: {
      chromeMediaSource: 'desktop',
      chromeMediaSourceId: id,
      maxWidth: width,
      maxHeight: height,
      maxFrameRate: settings.screenFramerate
    }
  } as unknown as MediaTrackConstraints;
  const stream = await navigator.mediaDevices.getUserMedia({
    video: constraints,
    audio: false
  });
  const [track, ...extra] = stream.getVideoTracks();
  extra.forEach((other) => other.stop());
  if (!track) {
    stream.getTracks().forEach((other) => other.stop());
    throw new Error('No replacement video track');
  }
  try {
    track.contentHint = settings.screenContentHint;
    // The mandatory capture constraints already cap resolution and FPS.
    return track;
  } catch (error) {
    track.stop();
    throw error;
  }
};
