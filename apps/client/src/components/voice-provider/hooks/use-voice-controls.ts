import { useDevices } from '@/components/devices-provider/hooks/use-devices';
import { usePushToTalkActive } from '@/features/app/hooks';
import { requestScreenShareOptions } from '@/features/dialogs/actions';
import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { currentVoiceChannelIdSelector } from '@/features/server/channels/selectors';
import { SoundType } from '@/features/server/types';
import { updateOwnVoiceState } from '@/features/server/voice/actions';
import { useOwnVoiceState } from '@/features/server/voice/hooks';
import { store } from '@/features/store';
import { voiceLogger } from '@/helpers/browser-logger';
import { getDesktopApi } from '@/helpers/desktop-api';
import { isDesktopApp } from '@/helpers/is-desktop-app';
import { playSound } from '@/helpers/sounds';
import { getTRPCClient } from '@/lib/trpc';
import { supportsVibekord } from '@/lib/vibekord-connection';
import type { TDeviceSettings } from '@/types';
import { getTrpcError } from '@sharkord/shared';
import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

type TScreenShareOptions = {
  settings: TDeviceSettings;
  systemAudio: boolean;
};

type TPendingMicRestoreState = {
  previousMicMuted: boolean;
  shouldRestoreOnUndeafen: boolean;
};

type TVoiceStateUpdate = {
  micMuted?: boolean;
  soundMuted?: boolean;
  webcamEnabled?: boolean;
  sharingScreen?: boolean;
};

type TUseVoiceControlsParams = {
  startMicStream: () => Promise<void>;
  localAudioStream: MediaStream | undefined;

  startWebcamStream: () => Promise<void>;
  stopWebcamStream: () => void;

  startScreenShareStream: (
    options?: TScreenShareOptions
  ) => Promise<MediaStreamTrack>;
  stopScreenShareStream: () => void;
};

const useVoiceControls = ({
  startMicStream,
  localAudioStream,
  startWebcamStream,
  stopWebcamStream,
  startScreenShareStream,
  stopScreenShareStream
}: TUseVoiceControlsParams) => {
  const { t } = useTranslation('common');
  const ownVoiceState = useOwnVoiceState();
  const currentVoiceChannelId = useCurrentVoiceChannelId();
  const isPushToTalk = usePushToTalkActive();

  const isTogglingMic = useRef(false);
  const isTogglingSound = useRef(false);
  const isTogglingWebcam = useRef(false);
  const isTogglingScreenShare = useRef(false);
  const { devices, saveDevices } = useDevices();
  const pendingMicRestoreStateRef = useRef<TPendingMicRestoreState | null>(
    null
  );

  const toggleMic = useCallback(async () => {
    if (isTogglingMic.current) return;
    const nextMicMuted = !ownVoiceState.micMuted;

    if (ownVoiceState.soundMuted && !nextMicMuted) {
      return;
    }

    if (ownVoiceState.serverMuted && !nextMicMuted) {
      toast.error(t('mutedByModerator'));

      return;
    }

    isTogglingMic.current = true;

    voiceLogger.info('mic: toggle requested', { micMuted: nextMicMuted });

    const previousPendingMicRestoreState = pendingMicRestoreStateRef.current;

    if (ownVoiceState.soundMuted) {
      pendingMicRestoreStateRef.current = null;
    }

    updateOwnVoiceState({ micMuted: nextMicMuted });

    if (!isPushToTalk) {
      playSound(
        nextMicMuted
          ? SoundType.OWN_USER_MUTED_MIC
          : SoundType.OWN_USER_UNMUTED_MIC
      );
    }

    if (!currentVoiceChannelId) {
      isTogglingMic.current = false;
      return;
    }

    const trpc = getTRPCClient();

    try {
      await trpc.voice.updateState.mutate({
        micMuted: nextMicMuted
      });

      if (!localAudioStream && !nextMicMuted) {
        await startMicStream();
      }
    } catch (error) {
      pendingMicRestoreStateRef.current = previousPendingMicRestoreState;

      updateOwnVoiceState({ micMuted: !nextMicMuted });
      voiceLogger.error('mic: toggle failed, rolled back', error, {
        micMuted: nextMicMuted
      });
      toast.error(getTrpcError(error, t('common:failedUpdateMicrophoneState')));
    } finally {
      isTogglingMic.current = false;
    }
  }, [
    t,
    ownVoiceState.micMuted,
    ownVoiceState.soundMuted,
    ownVoiceState.serverMuted,
    startMicStream,
    currentVoiceChannelId,
    localAudioStream,
    isPushToTalk
  ]);

  const toggleSound = useCallback(async () => {
    if (isTogglingSound.current) return;
    isTogglingSound.current = true;

    const nextSoundMuted = !ownVoiceState.soundMuted;
    const trpc = getTRPCClient();

    voiceLogger.info('sound: toggle requested', { soundMuted: nextSoundMuted });
    const previousPendingMicRestoreState = pendingMicRestoreStateRef.current;
    const nextVoiceState: TVoiceStateUpdate = {
      soundMuted: nextSoundMuted
    };

    if (nextSoundMuted) {
      const shouldRestoreOnUndeafen = !ownVoiceState.micMuted;

      pendingMicRestoreStateRef.current = {
        previousMicMuted: ownVoiceState.micMuted,
        shouldRestoreOnUndeafen
      };

      if (shouldRestoreOnUndeafen) {
        nextVoiceState.micMuted = true;
      }
    } else {
      const pendingMicRestoreState = pendingMicRestoreStateRef.current;

      if (
        pendingMicRestoreState?.shouldRestoreOnUndeafen &&
        !ownVoiceState.serverMuted
      ) {
        nextVoiceState.micMuted = pendingMicRestoreState.previousMicMuted;
      }

      pendingMicRestoreStateRef.current = null;
    }

    const rollbackVoiceState: TVoiceStateUpdate = {
      soundMuted: ownVoiceState.soundMuted
    };

    if (nextVoiceState.micMuted !== undefined) {
      rollbackVoiceState.micMuted = ownVoiceState.micMuted;
    }

    updateOwnVoiceState(nextVoiceState);
    playSound(
      nextSoundMuted
        ? SoundType.OWN_USER_MUTED_SOUND
        : SoundType.OWN_USER_UNMUTED_SOUND
    );

    if (!currentVoiceChannelId) {
      isTogglingSound.current = false;
      return;
    }

    try {
      await trpc.voice.updateState.mutate(nextVoiceState);

      if (!localAudioStream && nextVoiceState.micMuted === false) {
        await startMicStream();
      }
    } catch (error) {
      pendingMicRestoreStateRef.current = previousPendingMicRestoreState;
      updateOwnVoiceState(rollbackVoiceState);
      voiceLogger.error('sound: toggle failed, rolled back', error, {
        soundMuted: nextSoundMuted
      });
      toast.error(getTrpcError(error, t('common:failedUpdateSoundState')));
    } finally {
      isTogglingSound.current = false;
    }
  }, [
    t,
    ownVoiceState.soundMuted,
    ownVoiceState.micMuted,
    ownVoiceState.serverMuted,
    currentVoiceChannelId,
    localAudioStream,
    startMicStream
  ]);

  const toggleWebcam = useCallback(async () => {
    if (!currentVoiceChannelId) return;
    if (isTogglingWebcam.current) return;
    isTogglingWebcam.current = true;

    const newState = !ownVoiceState.webcamEnabled;
    const trpc = getTRPCClient();

    voiceLogger.info('webcam: toggle requested', { enabled: newState });

    updateOwnVoiceState({ webcamEnabled: newState });

    playSound(
      newState
        ? SoundType.OWN_USER_STARTED_WEBCAM
        : SoundType.OWN_USER_STOPPED_WEBCAM
    );

    try {
      if (newState) {
        await startWebcamStream();
      } else {
        stopWebcamStream();
      }

      await trpc.voice.updateState.mutate({
        webcamEnabled: newState
      });
    } catch (error) {
      updateOwnVoiceState({ webcamEnabled: false });

      try {
        await trpc.voice.updateState.mutate({ webcamEnabled: false });
      } catch {
        // ignore
      }

      voiceLogger.error('webcam: toggle failed, rolled back', error, {
        enabled: newState
      });
      toast.error(getTrpcError(error, t('common:failedUpdateWebcamState')));
    } finally {
      isTogglingWebcam.current = false;
    }
  }, [
    t,
    ownVoiceState.webcamEnabled,
    currentVoiceChannelId,
    startWebcamStream,
    stopWebcamStream
  ]);

  const toggleScreenShare = useCallback(async () => {
    if (isTogglingScreenShare.current) return;
    isTogglingScreenShare.current = true;

    const newState = !ownVoiceState.sharingScreen;
    const trpc = getTRPCClient();
    if (ownVoiceState.nativeScreenShare) {
      try {
        const channelId = currentVoiceChannelIdSelector(store.getState());
        await getDesktopApi()?.stopNativeCapture?.();
        if (currentVoiceChannelIdSelector(store.getState()) !== channelId)
          return;
        await trpc.voice.stopNativeShare.mutate();
        if (currentVoiceChannelIdSelector(store.getState()) !== channelId)
          return;
        updateOwnVoiceState({ nativeScreenShare: false, sharingScreen: false });
        playSound(SoundType.OWN_USER_STOPPED_SCREENSHARE);
      } catch (error) {
        toast.error(
          getTrpcError(error, t('common:failedUpdateScreenShareState'))
        );
      } finally {
        isTogglingScreenShare.current = false;
      }
      return;
    }
    let screenShareOptions: TScreenShareOptions | undefined;

    if (newState && isDesktopApp()) {
      const channelId = currentVoiceChannelIdSelector(store.getState());
      const desktop = getDesktopApi();
      let issued = false;
      let nativeStart = false;
      try {
        const nativeAvailable =
          supportsVibekord('native-whip-v1') &&
          !!desktop?.startNativeCaptureWithSettings &&
          !!desktop.stopNativeCapture &&
          (await desktop.nativeCaptureAvailable?.().catch(() => false)) ===
            true;
        if (currentVoiceChannelIdSelector(store.getState()) !== channelId)
          return;
        let chosen = await requestScreenShareOptions({
          settings: devices,
          nativeAvailable
        });
        if (
          !chosen ||
          currentVoiceChannelIdSelector(store.getState()) !== channelId
        )
          return;
        if (chosen.engine === 'obs') {
          nativeStart = true;
          if (
            !channelId ||
            !desktop?.startNativeCaptureWithSettings ||
            !supportsVibekord('native-whip-v1')
          )
            return;
          const { token } = await trpc.voice.createNativeShare.mutate();
          issued = true;
          if (currentVoiceChannelIdSelector(store.getState()) !== channelId)
            return;
          try {
            await desktop.startNativeCaptureWithSettings(
              token,
              chosen.profile,
              chosen.codec,
              chosen.bitrate,
              chosen.audio
            );
            if (currentVoiceChannelIdSelector(store.getState()) === channelId) {
              saveDevices(chosen.settings);
              playSound(SoundType.OWN_USER_STARTED_SCREENSHARE);
            }
            // Native state is published by the server, not optimistically set here.
            return;
          } catch (error) {
            // Only a known hardware failure triggers fallback. A dismissed
            // portal, denied permission or network failure must not open another picker.
            if (
              !(error instanceof Error) ||
              !error.message.endsWith('VIBEKORD_NATIVE_NO_HARDWARE_ENCODER')
            )
              throw error;
            if (currentVoiceChannelIdSelector(store.getState()) !== channelId)
              return;
            await trpc.voice.stopNativeShare.mutate();
            issued = false;
            nativeStart = false;
            if (currentVoiceChannelIdSelector(store.getState()) !== channelId)
              return;
            toast.info(
              'No working OBS hardware encoder. Choose Chromium settings to continue.'
            );
            // Audio is deliberately off initially: an application-only OBS
            // selection is not equivalent to Chromium system audio.
            chosen = await requestScreenShareOptions({
              settings: { ...chosen.settings, shareSystemAudio: false },
              nativeAvailable: false
            });
            if (
              !chosen ||
              currentVoiceChannelIdSelector(store.getState()) !== channelId
            )
              return;
          }
        }
        if (chosen.engine !== 'chromium') return;
        saveDevices(chosen.settings);
        screenShareOptions = {
          settings: chosen.settings,
          systemAudio: chosen.settings.shareSystemAudio
        };
      } catch (error) {
        if (
          nativeStart &&
          issued &&
          currentVoiceChannelIdSelector(store.getState()) === channelId
        ) {
          await trpc.voice.stopNativeShare.mutate().catch(() => undefined);
        }
        toast.error(
          getTrpcError(error, t('common:failedUpdateScreenShareState'))
        );
        return;
      } finally {
        if (!screenShareOptions) isTogglingScreenShare.current = false;
      }
    }

    voiceLogger.info('screen: toggle requested', { sharing: newState });

    if (!newState) {
      updateOwnVoiceState({ sharingScreen: false });
      playSound(SoundType.OWN_USER_STOPPED_SCREENSHARE);
    }

    try {
      if (newState) {
        await startScreenShareStream(screenShareOptions);

        updateOwnVoiceState({ sharingScreen: true });
        playSound(SoundType.OWN_USER_STARTED_SCREENSHARE);
        // The provider owns track lifetime, including source recovery.
      } else {
        stopScreenShareStream();
      }

      await trpc.voice.updateState.mutate({
        sharingScreen: newState
      });
    } catch (error) {
      updateOwnVoiceState({ sharingScreen: false });

      try {
        await trpc.voice.updateState.mutate({ sharingScreen: false });
      } catch {
        // ignore
      }

      if (error instanceof DOMException && error.name === 'NotAllowedError') {
        voiceLogger.info('screen: picker dismissed');

        return;
      }

      voiceLogger.error('screen: toggle failed, rolled back', error, {
        sharing: newState
      });
      toast.error(
        getTrpcError(error, t('common:failedUpdateScreenShareState'))
      );
    } finally {
      isTogglingScreenShare.current = false;
    }
  }, [
    t,
    ownVoiceState.sharingScreen,
    ownVoiceState.nativeScreenShare,
    devices,
    saveDevices,
    startScreenShareStream,
    stopScreenShareStream
  ]);

  return {
    toggleMic,
    toggleSound,
    toggleWebcam,
    toggleScreenShare
  };
};

export { useVoiceControls };
export type { TScreenShareOptions };
