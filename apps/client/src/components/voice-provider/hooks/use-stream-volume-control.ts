import { useCallback, useMemo } from 'react';
import { useVolumeControl } from '../volume-control-context';

type TStreamVolumeProps =
  | { type: 'user' | 'screen'; userId: number }
  | { type: 'external'; pluginId: string; streamKey: string };

export const useStreamVolumeControl = (props: TStreamVolumeProps) => {
  const {
    getVolume,
    setVolume,
    toggleMute,
    getUserVolumeKey,
    getUserScreenVolumeKey,
    getExternalVolumeKey
  } = useVolumeControl();

  const volumeKey =
    props.type === 'external'
      ? getExternalVolumeKey(props.pluginId, props.streamKey)
      : props.type === 'screen'
        ? getUserScreenVolumeKey(props.userId)
        : getUserVolumeKey(props.userId);

  const volume = getVolume(volumeKey);
  const isMuted = volume === 0;

  const handleSetVolume = useCallback(
    (val: number) => {
      setVolume(volumeKey, val);
    },
    [setVolume, volumeKey]
  );

  const handleToggleMute = useCallback(() => {
    toggleMute(volumeKey);
  }, [toggleMute, volumeKey]);

  return useMemo(
    () => ({
      volumeKey,
      volume,
      isMuted,
      setVolume: handleSetVolume,
      toggleMute: handleToggleMute
    }),
    [volumeKey, volume, isMuted, handleSetVolume, handleToggleMute]
  );
};
