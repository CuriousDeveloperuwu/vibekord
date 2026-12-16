import type { TNativePreviewPacket } from '@sharkord/shared';

type TLocalCaptureApi = {
  start: () => Promise<string | null>;
  stop: (captureId: string) => Promise<boolean>;
  onPacket: (listener: (packet: TNativePreviewPacket) => void) => () => void;
  onEnded: (listener: (captureId: string) => void) => () => void;
};

type TGeneratedTrack = MediaStreamTrack & {
  writable: WritableStream<VideoFrame>;
};

// Electron serializes this function into the page world. Keep it self-contained
// so it can return a real MediaStream without crossing context isolation.
const installLocalScreenCapture = () => {
  const page = window as Window & {
    vibekordLocalCapture?: TLocalCaptureApi;
    MediaStreamTrackGenerator?: new (init: {
      kind: 'video';
    }) => TGeneratedTrack;
  };
  const api = page.vibekordLocalCapture;
  const Generator = page.MediaStreamTrackGenerator;
  const media = navigator.mediaDevices;
  if (!api || !Generator || !window.VideoDecoder || !media?.getDisplayMedia)
    return;

  const original = media.getDisplayMedia.bind(media);
  let starting = false;
  media.getDisplayMedia = async (options) => {
    if (!navigator.userActivation.isActive || options?.video === false)
      return original(options);
    if (starting)
      throw new DOMException(
        'Screen capture is already starting',
        'InvalidStateError'
      );
    starting = true;

    let captureId: string | null = null;
    let decoder: VideoDecoder | undefined;
    let track: TGeneratedTrack | undefined;
    let writer: WritableStreamDefaultWriter<VideoFrame> | undefined;
    let stopTrack: (() => void) | undefined;
    let resolveFrame: (() => void) | undefined;
    let rejectFrame: ((reason: Error) => void) | undefined;
    let hasFrame = false;
    let closed = false;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let unsubscribePackets: (() => void) | undefined;
    let unsubscribeEnded: (() => void) | undefined;

    const close = (notify: boolean) => {
      if (closed) return;
      closed = true;
      clearTimeout(deadline);
      unsubscribePackets?.();
      unsubscribeEnded?.();
      if (decoder && decoder.state !== 'closed') decoder.close();
      writer?.abort().catch(() => undefined);
      stopTrack?.();
      if (notify) track?.dispatchEvent(new Event('ended'));
      if (captureId) api.stop(captureId).catch(() => undefined);
      if (!hasFrame) rejectFrame?.(new Error('Local OBS capture ended'));
    };

    try {
      unsubscribePackets = api.onPacket((packet) => {
        if (closed || !writer || !captureId || captureId !== packet.captureId)
          return;
        if (decoder?.state === 'closed') decoder = undefined;
        if (decoder && decoder.decodeQueueSize >= 8) {
          decoder.close();
          decoder = undefined;
        }
        try {
          if (!decoder) {
            if (!packet.key) return;
            const data = new Uint8Array(packet.data);
            let codec = 'av01.0.08M.08';
            if (packet.codec === 'h264') {
              codec = 'avc1.42e028';
              for (let i = 2; i + 4 < data.length; i++) {
                if (
                  data[i - 2] ||
                  data[i - 1] ||
                  data[i] !== 1 ||
                  (data[i + 1] & 31) !== 7
                )
                  continue;
                const profile = Array.from(
                  data.subarray(i + 2, i + 5),
                  (byte) => byte.toString(16).padStart(2, '0')
                ).join('');
                codec = `avc1.${profile}`;
                break;
              }
            }
            const instance = new VideoDecoder({
              output(frame) {
                const sink = writer;
                if (
                  closed ||
                  decoder !== instance ||
                  !sink ||
                  (sink.desiredSize ?? 0) <= 0
                ) {
                  frame.close();
                  return;
                }
                sink
                  .write(frame)
                  .then(
                    () => {
                      hasFrame = true;
                      resolveFrame?.();
                    },
                    () => close(true)
                  )
                  .finally(() => frame.close());
              },
              error() {
                if (decoder === instance) decoder = undefined;
              }
            });
            decoder = instance;
            instance.configure({ codec, optimizeForLatency: true });
          }
          decoder.decode(
            new EncodedVideoChunk({
              type: packet.key ? 'key' : 'delta',
              timestamp: packet.timestamp,
              data: new Uint8Array(packet.data)
            })
          );
        } catch {
          if (decoder && decoder.state !== 'closed') decoder.close();
          decoder = undefined;
        }
      });
      unsubscribeEnded = api.onEnded((id) => {
        if (id === captureId) close(true);
      });

      captureId = await api.start();
      if (!captureId) {
        close(false);
        return original(options);
      }

      track = new Generator({ kind: 'video' });
      stopTrack = track.stop.bind(track);
      track.stop = () => close(false);
      writer = track.writable.getWriter();
      await new Promise<void>((resolve, reject) => {
        resolveFrame = resolve;
        rejectFrame = reject;
        deadline = setTimeout(() => close(false), 12000);
      });
      clearTimeout(deadline);
      return new MediaStream([track]);
    } catch (error) {
      close(false);
      throw new DOMException(
        error instanceof Error ? error.message : 'Local OBS capture failed',
        'NotReadableError'
      );
    } finally {
      starting = false;
    }
  };
};

export { installLocalScreenCapture };
export type { TLocalCaptureApi };
