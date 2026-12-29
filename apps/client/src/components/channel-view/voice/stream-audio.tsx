import { useDevices } from '@/components/devices-provider/hooks/use-devices';
import {
  useVolume,
  type TVolumeKey
} from '@/components/voice-provider/volume-control-context';
import { useVoice } from '@/features/server/voice/hooks';
import { applyAudioOutputDevice } from '@/helpers/audio-output';
import { createStreamAudioPlayback } from '@/helpers/stream-audio-playback';
import { usePortalContainer } from '@sharkord/ui';
import { memo, useEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';

type TStreamAudioProps = {
  audioRef: RefObject<HTMLAudioElement | null>;
  stream: MediaStream | undefined;
  volumeKey: TVolumeKey;
  mutedForPreview?: boolean;
  'data-user-id'?: number;
  'data-stream-id'?: number;
};

// Only the component that actually renders the audio element owns its graph.
// The video cards and the audio-only components otherwise share the same refs.
const StreamAudio = memo(
  ({
    audioRef,
    stream,
    volumeKey,
    mutedForPreview = false,
    ...data
  }: TStreamAudioProps) => {
    const { ownVoiceState } = useVoice();
    const { devices } = useDevices();
    const volume = useVolume(volumeKey);
    const portalContainer = usePortalContainer();
    const muted = ownVoiceState.soundMuted || mutedForPreview;
    const playbackRef =
      useRef<ReturnType<typeof createStreamAudioPlayback>>(undefined);

    useEffect(() => {
      const element = audioRef.current;
      if (!element || !stream) return;

      const playback = createStreamAudioPlayback(element, stream, (error) => {
        console.warn('Volume boost unavailable:', error);
        toast.warning('Volume boost is unavailable. Playing at up to 100%.', {
          id: 'volume-boost-unavailable'
        });
      });
      playbackRef.current = playback;

      return () => {
        playback.dispose();
        playbackRef.current = undefined;
      };
    }, [audioRef, stream]);

    useEffect(() => {
      playbackRef.current?.update(volume, muted);
    }, [audioRef, stream, volume, muted]);

    useEffect(() => {
      void applyAudioOutputDevice(
        audioRef.current,
        devices.playbackId ?? 'default'
      );
    }, [audioRef, stream, devices.playbackId]);

    const audio = (
      <audio ref={audioRef} className="hidden" autoPlay playsInline {...data} />
    );

    // nobody may have clicked in the voice popout yet, and it could not play sound then
    return portalContainer ? createPortal(audio, document.body) : audio;
  }
);

export { StreamAudio };
