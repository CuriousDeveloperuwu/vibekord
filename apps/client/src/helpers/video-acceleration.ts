type TVideoAcceleration = 'hardware-reported' | 'software-reported' | 'unknown';

// Names are hints, not proof: Chromium wrappers can contain both a hardware
// and software implementation. The browser may omit the power-efficient flag.
const classifyVideoAcceleration = (
  implementation: unknown,
  powerEfficient: unknown
): TVideoAcceleration => {
  const name =
    typeof implementation === 'string' ? implementation.toLowerCase() : '';
  const hardware =
    /nvenc|nvdec|va-?api|videotoolbox|qsv|mediafoundation|mediacodec|d3d11|d3d12|v4l2|amf/.test(
      name
    );
  const software = /libvpx|openh264|libaom|dav1d|ffmpeg|software/.test(name);
  if (hardware && software) return 'unknown';
  if (software && powerEfficient !== true) return 'software-reported';
  if (hardware && powerEfficient !== false) return 'hardware-reported';
  return 'unknown';
};

const meanFrameTimeMs = (
  seconds: unknown,
  frames: unknown
): number | undefined => {
  if (
    typeof seconds !== 'number' ||
    typeof frames !== 'number' ||
    !Number.isFinite(seconds) ||
    !Number.isFinite(frames) ||
    seconds < 0 ||
    frames <= 0
  )
    return;
  return (seconds * 1000) / frames;
};

const getNativeVideoCodecs = (
  direction: 'send' | 'receive'
): string[] | undefined => {
  try {
    const endpoint =
      direction === 'send'
        ? globalThis.RTCRtpSender
        : globalThis.RTCRtpReceiver;
    const capabilities = endpoint?.getCapabilities?.('video');
    return capabilities?.codecs.map((codec) =>
      [codec.mimeType, codec.sdpFmtpLine].filter(Boolean).join('; ')
    );
  } catch {
    return undefined;
  }
};

export { classifyVideoAcceleration, getNativeVideoCodecs, meanFrameTimeMs };
