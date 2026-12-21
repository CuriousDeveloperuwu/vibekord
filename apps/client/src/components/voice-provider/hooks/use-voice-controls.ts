import { useDevices } from '@/components/devices-provider/hooks/use-devices';
import {
  loadScreenSharePreferences,
  selectScreenShareEngine
} from '@/components/dialogs/screen-share-options/preferences';
import type { TScreenShareChoice } from '@/components/dialogs/screen-share-options/types';
import { usePushToTalkActive } from '@/features/app/hooks';
import { requestScreenShareOptions } from '@/features/dialogs/actions';
import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { currentVoiceChannelIdSelector } from '@/features/server/channels/selectors';
import {
  useCan,
  useChannelCan,
  usePublicServerSettings
} from '@/features/server/hooks';
import { SoundType } from '@/features/server/types';
import { updateOwnVoiceState } from '@/features/server/voice/actions';
import { useOwnVoiceState } from '@/features/server/voice/hooks';
import { ownVoiceStateSelector } from '@/features/server/voice/selectors';
import { store } from '@/features/store';
import { voiceLogger } from '@/helpers/browser-logger';
import { getDesktopApi } from '@/helpers/desktop-api';
import { isDesktopApp } from '@/helpers/is-desktop-app';
import { playSound } from '@/helpers/sounds';
import { getTRPCClient } from '@/lib/trpc';
import { supportsVibekord } from '@/lib/vibekord-connection';
import type { TDeviceSettings } from '@/types';
import {
  ChannelPermission,
  Permission,
  clampStreamBitrate,
  getTrpcError,
  isNativeCaptureCancelled,
  isNativeScreenCodec,
  nativeCaptureSettings,
  streamBitrateBounds,
  type TQuickStreamWindowTarget
} from '@sharkord/shared';
import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  createQuickSessionGuard,
  stopOwnedQuickNativeCapture
} from '../quick-stream-lifecycle';

type TScreenShareOptions = {
  settings: TDeviceSettings;
  systemAudio: boolean;
  quickTarget?: TQuickStreamWindowTarget;
  quickPickerTicket?: string;
  voiceSessionValid?: () => boolean;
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
  startMicStream: () => Promise<boolean>;
  localAudioStream: MediaStream | undefined;

  startWebcamStream: () => Promise<void>;
  stopWebcamStream: () => void;

  startScreenShareStream: (
    options?: TScreenShareOptions
  ) => Promise<MediaStreamTrack>;
  stopScreenShareStream: () => void;
  switchScreenShareStream: (sessionValid: () => boolean) => Promise<boolean>;
  getScreenShareIdentity: () => MediaStream | undefined;
  getVoiceSessionIdentity: () => object | undefined;
};

const useVoiceControls = ({
  startMicStream,
  localAudioStream,
  startWebcamStream,
  stopWebcamStream,
  startScreenShareStream,
  switchScreenShareStream,
  stopScreenShareStream,
  getScreenShareIdentity,
  getVoiceSessionIdentity
}: TUseVoiceControlsParams) => {
  const { t } = useTranslation('common');
  const server = usePublicServerSettings();
  const serverCap = server?.webRtcMaxBitrate;
  const ownVoiceState = useOwnVoiceState();
  const currentVoiceChannelId = useCurrentVoiceChannelId();
  const isPushToTalk = usePushToTalkActive();
  const can = useCan();
  const channelCan = useChannelCan(currentVoiceChannelId);
  const quickOwner = useRef<
    | ({ channelId: number; session: object } & (
        | { kind: 'chromium'; stream: MediaStream }
        | { kind: 'obs'; captureId: string }
      ))
    | undefined
  >(undefined);

  const isTogglingMic = useRef(false);
  const isTogglingSound = useRef(false);
  const isTogglingWebcam = useRef(false);
  const isTogglingScreenShare = useRef(false);
  const cancelNativeScreenShareStart = useRef<
    (() => Promise<void>) | undefined
  >(undefined);
  const { devices, saveDevices } = useDevices();
  const pendingMicRestoreStateRef = useRef<TPendingMicRestoreState | null>(
    null
  );

  const toggleMic = useCallback(async () => {
    if (isTogglingMic.current) return;
    const guard = createQuickSessionGuard(
      () => currentVoiceChannelIdSelector(store.getState()),
      getVoiceSessionIdentity
    );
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

      if (!guard.isCurrent()) return;
      if (!localAudioStream && !nextMicMuted && !(await startMicStream()))
        throw new Error('Microphone unavailable');
    } catch (error) {
      if (!guard.isCurrent()) return;
      pendingMicRestoreStateRef.current = previousPendingMicRestoreState;

      // A failed unmute must remain muted locally and on the server.
      updateOwnVoiceState({ micMuted: true });
      void trpc.voice.updateState
        .mutate({ micMuted: true })
        .catch(() => undefined);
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
    isPushToTalk,
    getVoiceSessionIdentity
  ]);

  const toggleSound = useCallback(async () => {
    if (isTogglingSound.current) return;
    isTogglingSound.current = true;

    const guard = createQuickSessionGuard(
      () => currentVoiceChannelIdSelector(store.getState()),
      getVoiceSessionIdentity
    );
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

      if (!guard.isCurrent()) return;
      if (
        !localAudioStream &&
        nextVoiceState.micMuted === false &&
        !(await startMicStream())
      )
        throw new Error('Microphone unavailable');
    } catch (error) {
      if (!guard.isCurrent()) return;
      pendingMicRestoreStateRef.current = previousPendingMicRestoreState;
      updateOwnVoiceState(rollbackVoiceState);
      void trpc.voice.updateState
        .mutate(rollbackVoiceState)
        .catch(() => undefined);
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
    startMicStream,
    getVoiceSessionIdentity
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

  const runScreenShareToggle = useCallback(
    async (quick: boolean) => {
      if (isTogglingScreenShare.current) {
        const cancel = cancelNativeScreenShareStart.current;
        if (!quick && cancel) await cancel();
        return;
      }
      const guard = createQuickSessionGuard(
        () => currentVoiceChannelIdSelector(store.getState()),
        getVoiceSessionIdentity
      );
      const channelAtStart = guard.channelId;
      const sessionAtStart = guard.session;
      const sameVoiceSession = guard.isCurrent;
      const voice = quick
        ? ownVoiceStateSelector(store.getState())
        : ownVoiceState;
      const desktop = getDesktopApi();
      if (quick) {
        if (
          !channelAtStart ||
          !sessionAtStart ||
          !sameVoiceSession() ||
          !desktop?.prepareQuickStream ||
          !desktop.verifyQuickStream
        )
          return;
        const owner = quickOwner.current;
        if (
          owner?.kind === 'obs' &&
          owner.channelId === channelAtStart &&
          owner.session === sessionAtStart
        ) {
          // Never stop by view or user alone: a manual OBS stream may have replaced ours.
          isTogglingScreenShare.current = true;
          try {
            const stop = desktop.stopQuickNativeCapture;
            if (!stop) return;
            const stopped = await stopOwnedQuickNativeCapture(
              owner,
              () => quickOwner.current,
              () => {
                quickOwner.current = undefined;
              },
              stop
            );
            if (stopped) playSound(SoundType.OWN_USER_STOPPED_SCREENSHARE);
            // WHIP DELETE/transport cleanup publishes state for the exact resource.
            // No unscoped stopNativeShare RPC that could stop a replacement stream.
          } catch (error) {
            toast.error(
              getTrpcError(error, t('common:failedUpdateScreenShareState'))
            );
          } finally {
            await desktop.cancelQuickStream?.().catch(() => undefined);
            isTogglingScreenShare.current = false;
          }
          return;
        }
        if (voice.nativeScreenShare) return;
        if (voice.sharingScreen) {
          if (
            owner?.kind !== 'chromium' ||
            owner.channelId !== channelAtStart ||
            owner.session !== sessionAtStart ||
            owner.stream !== getScreenShareIdentity()
          )
            return;
        } else if (
          !can(Permission.SHARE_SCREEN) ||
          !channelCan(ChannelPermission.SHARE_SCREEN) ||
          getScreenShareIdentity()
        )
          return;
      }
      if (!sameVoiceSession()) return;
      let trpc: ReturnType<typeof getTRPCClient>;
      try {
        trpc = getTRPCClient();
      } catch (error) {
        toast.error(
          getTrpcError(error, t('common:failedUpdateScreenShareState'))
        );
        return;
      }

      isTogglingScreenShare.current = true;
      if (!voice.nativeScreenShare) quickOwner.current = undefined;

      const newState = !voice.sharingScreen;
      if (voice.nativeScreenShare) {
        try {
          await getDesktopApi()?.stopNativeCapture?.();
          if (!sameVoiceSession()) return;
          await trpc.voice.stopNativeShare.mutate();
          if (!sameVoiceSession()) return;
          quickOwner.current = undefined;
          updateOwnVoiceState({
            nativeScreenShare: false,
            sharingScreen: false
          });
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

      if (newState && quick) {
        try {
          const target = await desktop?.prepareQuickStream?.(
            {
              screenResolution: devices.screenResolution,
              screenFramerate: devices.screenFramerate,
              screenCodec: devices.screenCodec,
              screenBitrate: devices.screenBitrate,
              screenContentHint: devices.screenContentHint
            },
            true
          );
          if (!target) {
            if (desktop?.quickStreamDirect && sameVoiceSession())
              toast.error(t('common:failedUpdateScreenShareState'));
            return;
          }
          if (
            !sameVoiceSession() ||
            !channelAtStart ||
            !sessionAtStart ||
            ownVoiceStateSelector(store.getState()).sharingScreen ||
            getScreenShareIdentity()
          )
            return;
          const settings: TDeviceSettings = {
            ...devices,
            screenResolution: target.profile
              .screenResolution as TDeviceSettings['screenResolution'],
            screenFramerate: target.profile.screenFramerate,
            screenCodec: target.profile
              .screenCodec as TDeviceSettings['screenCodec'],
            screenBitrate: target.profile.screenBitrate,
            screenContentHint: target.profile
              .screenContentHint as TDeviceSettings['screenContentHint'],
            shareSystemAudio:
              desktop?.quickStreamDirect === true && devices.shareSystemAudio
          };
          if (target.mode === 'picker' || desktop?.quickStreamDirect) {
            const sameSession = () =>
              sameVoiceSession() &&
              !ownVoiceStateSelector(store.getState()).sharingScreen &&
              !ownVoiceStateSelector(store.getState()).nativeScreenShare &&
              !getScreenShareIdentity();
            const nativeAvailable =
              (target.mode === 'picker' || target.nativeCapture === true) &&
              supportsVibekord('native-whip-v1') &&
              !!desktop?.startQuickNativeCapture &&
              !!desktop.stopQuickNativeCapture &&
              (await desktop.nativeCaptureAvailable?.().catch(() => false)) ===
                true;
            if (!sameSession()) return;
            let chosen: TScreenShareChoice | null;
            if (desktop?.quickStreamDirect) {
              const preferences = loadScreenSharePreferences();
              const defaultEngine = nativeAvailable
                ? await desktop
                    .getDefaultScreenShareEngine?.()
                    .catch(() => undefined)
                : undefined;
              if (!sameSession()) return;
              const engine = selectScreenShareEngine(
                { ...preferences, engine: defaultEngine ?? preferences.engine },
                nativeAvailable
              );
              if (engine === 'obs') {
                const bounds = streamBitrateBounds(serverCap, true);
                const nativeSettings = nativeCaptureSettings({
                  ...settings,
                  screenCodec: isNativeScreenCodec(settings.screenCodec)
                    ? settings.screenCodec
                    : 'auto',
                  screenBitrate: clampStreamBitrate(
                    settings.screenBitrate,
                    serverCap,
                    true
                  )
                });
                if (!bounds.supported || !nativeSettings)
                  throw new Error(t('common:failedUpdateScreenShareState'));
                chosen = {
                  engine,
                  settings,
                  ...nativeSettings,
                  audio:
                    settings.shareSystemAudio && desktop.automaticShareAudio
                      ? 'auto'
                      : 'off'
                };
              } else chosen = { engine, settings };
            } else {
              chosen = await requestScreenShareOptions({
                settings,
                nativeAvailable,
                rememberEngine: false,
                isCurrent: sameSession
              });
            }
            if (!chosen || !sameSession()) return;
            if (chosen.engine === 'obs') {
              if (
                !nativeAvailable ||
                !desktop?.startQuickNativeCapture ||
                !channelAtStart ||
                !supportsVibekord('native-whip-v1')
              )
                return;
              const { token } = await trpc.voice.createNativeShare.mutate();
              if (!sameSession()) return;
              let captureId: string;
              try {
                captureId = await desktop.startQuickNativeCapture(
                  target.ticket,
                  token,
                  chosen.profile,
                  chosen.codec,
                  chosen.bitrate,
                  chosen.audio
                );
              } catch (error) {
                // The existing relay removes its own resource. Clear an unstarted
                // reservation only while the original channel remains idle.
                if (sameSession())
                  await trpc.voice.stopNativeShare
                    .mutate()
                    .catch(() => undefined);
                if (isNativeCaptureCancelled(error)) {
                  voiceLogger.info('screen: picker dismissed');
                  return;
                }
                throw error;
              }
              if (!sameVoiceSession()) {
                await desktop
                  .stopQuickNativeCapture?.(captureId)
                  .catch(() => undefined);
                return;
              }
              quickOwner.current = {
                kind: 'obs',
                channelId: channelAtStart,
                session: sessionAtStart,
                captureId
              };
              playSound(SoundType.OWN_USER_STARTED_SCREENSHARE);
              return;
            }
            if (!sameSession()) return;
            // Claim the ticket immediately before getDisplayMedia, not before
            // the provider's asynchronous League preparation.
            if (target.mode === 'picker') {
              screenShareOptions = {
                settings: chosen.settings,
                systemAudio: chosen.settings.shareSystemAudio,
                quickPickerTicket: target.ticket
              };
            } else {
              screenShareOptions = {
                settings: chosen.settings,
                systemAudio:
                  target.applicationAudio === true &&
                  chosen.settings.shareSystemAudio,
                quickTarget: target
              };
            }
          } else {
            screenShareOptions = {
              settings,
              systemAudio: false,
              quickTarget: target
            };
          }
        } catch (error) {
          toast.error(
            getTrpcError(error, t('common:failedUpdateScreenShareState'))
          );
          return;
        } finally {
          if (!screenShareOptions) {
            await desktop?.cancelQuickStream?.().catch(() => undefined);
            isTogglingScreenShare.current = false;
          }
        }
      } else if (newState && isDesktopApp()) {
        const channelId = channelAtStart;
        const desktop = getDesktopApi();
        let issued = false;
        let nativeStart = false;
        let cancellation: Promise<void | undefined> | undefined;
        try {
          const nativeAvailable =
            supportsVibekord('native-whip-v1') &&
            !!desktop?.startNativeCaptureWithSettings &&
            !!desktop.stopNativeCapture &&
            (await desktop.nativeCaptureAvailable?.().catch(() => false)) ===
              true;
          if (!sameVoiceSession()) return;
          let chosen = await requestScreenShareOptions({
            settings: devices,
            nativeAvailable
          });
          if (!chosen || !sameVoiceSession()) return;
          if (chosen.engine === 'obs') {
            nativeStart = true;
            if (
              !channelId ||
              !desktop?.startNativeCaptureWithSettings ||
              !desktop.stopNativeCapture ||
              !supportsVibekord('native-whip-v1')
            )
              return;
            const { token } = await trpc.voice.createNativeShare.mutate();
            issued = true;
            if (!sameVoiceSession()) return;
            const stopNativeCapture = desktop.stopNativeCapture;
            cancelNativeScreenShareStart.current = async () => {
              cancelNativeScreenShareStart.current = undefined;
              cancellation = stopNativeCapture().catch(() => undefined);
              await cancellation;
            };
            try {
              await desktop.startNativeCaptureWithSettings(
                token,
                chosen.profile,
                chosen.codec,
                chosen.bitrate,
                chosen.audio
              );
              if (cancellation) return;
              if (sameVoiceSession()) {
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
              if (cancellation) throw error;
              cancelNativeScreenShareStart.current = undefined;
              if (!sameVoiceSession()) return;
              await trpc.voice.stopNativeShare.mutate();
              issued = false;
              nativeStart = false;
              if (!sameVoiceSession()) return;
              toast.info(
                'No working OBS hardware encoder. Choose Chromium settings to continue.'
              );
              // Audio is deliberately off initially: an application-only OBS
              // selection is not equivalent to Chromium system audio.
              chosen = await requestScreenShareOptions({
                settings: { ...chosen.settings, shareSystemAudio: false },
                nativeAvailable: false
              });
              if (!chosen || !sameVoiceSession()) return;
            }
          }
          if (chosen.engine !== 'chromium') return;
          saveDevices(chosen.settings);
          screenShareOptions = {
            settings: chosen.settings,
            systemAudio: chosen.settings.shareSystemAudio
          };
        } catch (error) {
          await cancellation;
          if (nativeStart && issued && sameVoiceSession()) {
            await trpc.voice.stopNativeShare.mutate().catch(() => undefined);
          }
          if (isNativeCaptureCancelled(error)) {
            voiceLogger.info('screen: picker dismissed');
          } else if (!cancellation) {
            toast.error(
              getTrpcError(error, t('common:failedUpdateScreenShareState'))
            );
          }
          return;
        } finally {
          cancelNativeScreenShareStart.current = undefined;
          await cancellation;
          if (!screenShareOptions) isTogglingScreenShare.current = false;
        }
      }

      voiceLogger.info('screen: toggle requested', { sharing: newState });

      if (!newState) {
        updateOwnVoiceState({ sharingScreen: false });
        playSound(SoundType.OWN_USER_STOPPED_SCREENSHARE);
      }

      let startedStream: MediaStream | undefined;
      try {
        if (newState) {
          if (!sameVoiceSession()) return;
          const track = await startScreenShareStream({
            ...(screenShareOptions ?? { settings: devices, systemAudio: true }),
            voiceSessionValid: sameVoiceSession
          });
          if (!sameVoiceSession()) {
            track.stop();
            return;
          }
          startedStream = getScreenShareIdentity();
          if (quick) {
            const stream = startedStream;
            if (!stream || !channelAtStart || !sessionAtStart)
              throw new Error('Quick Stream cancelled');
            quickOwner.current = {
              kind: 'chromium',
              channelId: channelAtStart,
              session: sessionAtStart,
              stream
            };
          }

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
        if (!sameVoiceSession()) return;
        if (quick) quickOwner.current = undefined;
        if (startedStream && startedStream === getScreenShareIdentity()) {
          stopScreenShareStream();
        }
        updateOwnVoiceState({ sharingScreen: false });

        try {
          await trpc.voice.updateState.mutate({ sharingScreen: false });
        } catch {
          // ignore
        }

        if (
          isNativeCaptureCancelled(error) ||
          (error instanceof DOMException && error.name === 'NotAllowedError')
        ) {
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
        if (quick) await desktop?.cancelQuickStream?.().catch(() => undefined);
        isTogglingScreenShare.current = false;
      }
    },
    [
      t,
      serverCap,
      ownVoiceState,
      devices,
      saveDevices,
      startScreenShareStream,
      stopScreenShareStream,
      getScreenShareIdentity,
      getVoiceSessionIdentity,
      can,
      channelCan
    ]
  );
  const switchScreenShare = useCallback(async () => {
    if (
      isTogglingScreenShare.current ||
      !can(Permission.SHARE_SCREEN) ||
      !channelCan(ChannelPermission.SHARE_SCREEN)
    )
      return;
    const guard = createQuickSessionGuard(
      () => currentVoiceChannelIdSelector(store.getState()),
      getVoiceSessionIdentity
    );
    const voice = ownVoiceStateSelector(store.getState());
    if (
      !guard.channelId ||
      !guard.session ||
      !guard.isCurrent() ||
      !voice.sharingScreen
    )
      return;
    const desktop = getDesktopApi();
    if (voice.nativeScreenShare && !desktop?.switchNativeCapture) return;
    isTogglingScreenShare.current = true;
    try {
      const changed = voice.nativeScreenShare
        ? await desktop!.switchNativeCapture!()
        : await switchScreenShareStream(guard.isCurrent);
      if (changed && guard.isCurrent()) quickOwner.current = undefined;
    } catch (error) {
      if (
        guard.isCurrent() &&
        !(error instanceof DOMException && error.name === 'NotAllowedError')
      )
        toast.error(t('failedSwitchScreenShare'));
    } finally {
      isTogglingScreenShare.current = false;
    }
  }, [can, channelCan, getVoiceSessionIdentity, switchScreenShareStream, t]);
  const toggleScreenShare = useCallback(
    () => runScreenShareToggle(false),
    [runScreenShareToggle]
  );
  const toggleQuickStream = useCallback(
    () => runScreenShareToggle(true),
    [runScreenShareToggle]
  );

  return {
    toggleMic,
    toggleSound,
    toggleWebcam,
    toggleScreenShare,
    switchScreenShare,
    toggleQuickStream
  };
};

export { useVoiceControls };
export type { TScreenShareOptions };
