import { useDevices } from '@/components/devices-provider/hooks/use-devices';
import {
  useMuteHiddenPlugins,
  useNotificationSounds
} from '@/features/app/hooks';
import type { IRootState } from '@/features/store';
import { applyAudioOutputDevice } from '@/helpers/audio-output';
import type { TPluginAudio } from '@sharkord/shared';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { canUsePluginUiSelector } from '../selectors';
import { useOwnVoiceState } from '../voice/hooks';
import { usePluginPageVisible } from './page-visible-context';
import { usePluginId } from './plugin-id-context';

type TAudioSettings = {
  playbackId: string;
  level: number;
  isMuted: boolean;
};

const usePluginAudio = (volume = 100): TPluginAudio => {
  const pluginId = usePluginId();
  const allowed = useSelector(
    (state: IRootState) => !!pluginId && canUsePluginUiSelector(state, pluginId)
  );
  const sounds = useNotificationSounds();

  const isPageVisible = usePluginPageVisible();
  const isMuted = useMuteHiddenPlugins() && !isPageVisible;

  const { soundMuted } = useOwnVoiceState();
  const { devices } = useDevices();

  const playbackId = devices.playbackId ?? 'default';
  const enabled = allowed && sounds && !soundMuted;
  const level = Math.min(100, Math.max(0, volume || 0)) / 100;

  const [playing, setPlaying] = useState(false);
  const current = useRef<HTMLAudioElement | null>(null);
  const objectUrl = useRef<string | null>(null);
  const settings = useRef<TAudioSettings | null>(null);

  const stop = useCallback(() => {
    const audio = current.current;

    if (!audio) return;

    current.current = null;

    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();

    if (objectUrl.current) {
      URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = null;
    }

    setPlaying(false);
  }, []);

  useLayoutEffect(() => {
    if (!enabled) {
      settings.current = null;

      stop();

      return;
    }

    const audio = current.current;

    if (audio) {
      audio.volume = level;
      audio.muted = isMuted;

      if (settings.current?.playbackId !== playbackId) {
        applyAudioOutputDevice(audio, playbackId);
      }
    }

    settings.current = { playbackId, level, isMuted };
  }, [enabled, playbackId, level, isMuted, stop]);

  useLayoutEffect(
    () => () => {
      settings.current = null;
      stop();
    },
    [stop]
  );

  const play = useCallback<TPluginAudio['play']>(
    async (source, options) => {
      const preferences = settings.current;

      if (!preferences || !source) return false;

      stop();

      const audio = new Audio();
      current.current = audio;

      try {
        audio.volume = preferences.level;
        audio.muted = preferences.isMuted;
        audio.loop = options?.loop ?? false;
        audio.onended = stop;
        audio.onerror = stop;

        if (typeof source === 'string') {
          audio.src = source;
        } else {
          const url = URL.createObjectURL(source);

          audio.src = url;
          objectUrl.current = url;
        }

        await applyAudioOutputDevice(audio, preferences.playbackId);

        if (current.current !== audio) return false;

        await audio.play();

        if (current.current !== audio) return false;

        setPlaying(true);

        return true;
      } catch {
        if (current.current === audio) {
          stop();
        }

        return false;
      }
    },
    [stop]
  );

  return useMemo(
    () => ({ enabled, playing, play, stop }),
    [enabled, playing, play, stop]
  );
};

export { usePluginAudio };
