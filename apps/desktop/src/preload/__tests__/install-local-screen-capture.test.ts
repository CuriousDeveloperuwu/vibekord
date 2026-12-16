import type { TNativePreviewPacket } from '@sharkord/shared';
import { expect, test } from 'bun:test';
import { installLocalScreenCapture } from '../install-local-screen-capture';

test('preserves Chromium fallback and hands an OBS track to the standard capture caller', async () => {
  const keys = [
    'window',
    'navigator',
    'MediaStream',
    'VideoDecoder',
    'EncodedVideoChunk'
  ] as const;
  const descriptors = keys.map((key) =>
    Object.getOwnPropertyDescriptor(globalThis, key)
  );
  const set = (key: string, value: unknown) =>
    Object.defineProperty(globalThis, key, { configurable: true, value });
  let useObs = false;
  let active = true;
  let stopCalls = 0;
  let originalCalls = 0;
  let listener: ((packet: TNativePreviewPacket) => void) | undefined;
  class Track extends EventTarget {
    writable = new WritableStream({ write: () => undefined });
    stop() {}
  }
  class Stream {
    constructor(readonly tracks: Track[]) {}
  }
  class Decoder {
    decodeQueueSize = 0;
    state = 'configured';
    constructor(
      private config: { output: (frame: { close(): void }) => void }
    ) {}
    configure() {}
    decode() {
      this.config.output({ close() {} });
    }
    close() {
      this.state = 'closed';
    }
  }
  const original = new Stream([]);
  const media = {
    async getDisplayMedia(
      _options?: DisplayMediaStreamOptions
    ): Promise<Stream> {
      originalCalls++;
      return original;
    }
  };

  try {
    set('window', {
      VideoDecoder: Decoder,
      MediaStreamTrackGenerator: Track,
      vibekordLocalCapture: {
        async start() {
          return useObs ? 'capture' : null;
        },
        async stop() {
          stopCalls++;
          return true;
        },
        onPacket(receive: typeof listener) {
          listener = receive;
          return () => {
            listener = undefined;
          };
        },
        onEnded() {
          return () => undefined;
        }
      }
    });
    set('navigator', {
      mediaDevices: media,
      userActivation: {
        get isActive() {
          return active;
        }
      }
    });
    set('MediaStream', Stream);
    set('VideoDecoder', Decoder);
    set('EncodedVideoChunk', class {});
    installLocalScreenCapture();
    expect(await media.getDisplayMedia()).toBe(original);

    useObs = true;
    active = false;
    expect(await media.getDisplayMedia()).toBe(original);
    active = true;
    const pending = media.getDisplayMedia();
    await Promise.resolve();
    listener?.({
      captureId: 'capture',
      codec: 'h264',
      timestamp: 0,
      key: true,
      data: new Uint8Array([0, 0, 1, 0x67, 0x42, 0xe0, 0x28])
    });
    const stream = await pending;
    expect(stream.tracks).toHaveLength(1);
    stream.tracks[0].stop();
    expect(stopCalls).toBe(1);
    expect(originalCalls).toBe(2);
    expect(listener).toBeUndefined();
  } finally {
    keys.forEach((key, index) => {
      const descriptor = descriptors[index];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
});
