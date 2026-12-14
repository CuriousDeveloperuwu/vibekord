import { getDesktopApi } from '@/helpers/desktop-api';
import { useEffect, useState } from 'react';

type TVideoTrackGenerator = MediaStreamTrack & {
  writable: WritableStream<VideoFrame>;
};

const getAvcCodec = (bytes: Uint8Array) => {
  // OBS hardware encoders output Annex B. Use the actual profile and level
  // from the SPS instead of assuming every screen share is 720p baseline.
  for (let i = 2; i + 4 < bytes.length; i++) {
    if (
      bytes[i - 2] === 0 &&
      bytes[i - 1] === 0 &&
      bytes[i] === 1 &&
      (bytes[i + 1] & 31) === 7
    ) {
      const profile = bytes.subarray(i + 2, i + 5);
      return `avc1.${Array.from(profile, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
    }
  }
  return 'avc1.42e028';
};

const useNativePreview = (enabled: boolean) => {
  const [stream, setStream] = useState<MediaStream>();
  useEffect(() => {
    if (!enabled) return;
    const desktop = getDesktopApi();
    const Generator = (
      window as Window & {
        MediaStreamTrackGenerator?: new (init: {
          kind: 'video';
        }) => TVideoTrackGenerator;
      }
    ).MediaStreamTrackGenerator;
    if (!desktop?.onNativePreviewPacket || !Generator || !window.VideoDecoder)
      return;

    const track = new Generator({ kind: 'video' });
    const output = new MediaStream([track]);
    const writer = track.writable.getWriter();
    let decoder: VideoDecoder | undefined;
    let captureId: string | undefined;
    let needsKey = true;
    let active = true;
    let hasFrame = false;
    const unsubscribe = desktop.onNativePreviewPacket((packet) => {
      if (!active) return;
      if (captureId !== packet.captureId || decoder?.state === 'closed') {
        if (decoder && decoder.state !== 'closed') decoder.close();
        decoder = undefined;
        captureId = packet.captureId;
        needsKey = true;
      }
      if (decoder && decoder.decodeQueueSize >= 8) {
        decoder.close();
        decoder = undefined;
        needsKey = true;
      }
      if (needsKey && !packet.key) return;

      try {
        if (!decoder) {
          const next = new VideoDecoder({
            output(frame) {
              if (active && decoder === next && (writer.desiredSize ?? 0) > 0) {
                if (!hasFrame) {
                  hasFrame = true;
                  setStream(output);
                }
                writer
                  .write(frame)
                  .catch(() => undefined)
                  .finally(() => frame.close());
              } else {
                frame.close();
              }
            },
            error() {
              if (decoder !== next) return;
              decoder = undefined;
              needsKey = true;
            }
          });
          decoder = next;
          next.configure({
            codec:
              packet.codec === 'h264'
                ? getAvcCodec(packet.data)
                : 'av01.0.08M.08',
            optimizeForLatency: true
          });
        }
        decoder.decode(
          new EncodedVideoChunk({
            type: packet.key ? 'key' : 'delta',
            timestamp: packet.timestamp,
            data: new Uint8Array(packet.data)
          })
        );
        needsKey = false;
      } catch {
        if (decoder && decoder.state !== 'closed') decoder.close();
        decoder = undefined;
        needsKey = true;
      }
    });

    return () => {
      active = false;
      unsubscribe();
      if (decoder && decoder.state !== 'closed') decoder.close();
      track.stop();
      writer.abort().catch(() => undefined);
      setStream(undefined);
    };
  }, [enabled]);

  return enabled ? stream : undefined;
};

export { useNativePreview };
