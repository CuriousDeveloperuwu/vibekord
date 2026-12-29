import { useCurrentVoiceChannelId } from '@/features/server/channels/hooks';
import { useVoiceUsersByChannelId } from '@/features/server/hooks';
import { useOwnUserId } from '@/features/server/users/hooks';
import {
  useHideOwnScreenShare,
  useVoice,
  useVoiceChannelExternalStreamsList
} from '@/features/server/voice/hooks';
import { getRenderedUsername } from '@/helpers/get-rendered-username';
import { closeVoicePopout, useVoicePopout } from '@/helpers/voice-popout';
import { StreamKind } from '@sharkord/shared';
import { memo, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { PopoutControls } from './popout-controls';
import { PopoutTile } from './popout-tile';
import { PopoutUserTile } from './popout-user-tile';

type TVoicePopoutContentProps = {
  channelId: number;
};

const VoicePopoutContent = memo(({ channelId }: TVoicePopoutContentProps) => {
  const { t } = useTranslation('topbar');
  const users = useVoiceUsersByChannelId(channelId);
  const externalList = useVoiceChannelExternalStreamsList(channelId);
  const ownUserId = useOwnUserId();
  const hideOwnScreenShare = useHideOwnScreenShare();
  const {
    remoteUserStreams,
    externalStreams,
    localVideoStream,
    localScreenShareStream
  } = useVoice();
  const [focusedId, setFocusedId] = useState<string>();

  const toggleFocus = useCallback(
    (id: string) =>
      setFocusedId((current) => (current === id ? undefined : id)),
    []
  );

  const screens = users.flatMap((user) => {
    const isOwn = user.id === ownUserId;
    const stream = isOwn
      ? localScreenShareStream
      : remoteUserStreams[user.id]?.[StreamKind.SCREEN];

    if (!user.state.sharingScreen || !stream) return [];
    if (isOwn && hideOwnScreenShare) return [];

    return [{ id: `screen-${user.id}`, user, stream, isRemote: !isOwn }];
  });
  const externals = externalList.flatMap(({ streamId, title }) => {
    const stream = externalStreams[streamId]?.videoStream;

    return stream
      ? [{ id: `external-${streamId}`, streamId, title, stream }]
      : [];
  });
  const ids = [
    ...screens.map(({ id }) => id),
    ...externals.map(({ id }) => id),
    ...users.map(({ id }) => `user-${id}`)
  ];
  // whoever was focused may have left
  const shownId = ids.find((id) => id === focusedId);
  const isShown = (id: string) => shownId === undefined || shownId === id;

  return (
    <div
      data-testid="voice-popout"
      className="flex h-dvh w-full flex-col bg-background text-foreground"
    >
      <div className="grid min-h-0 flex-1 auto-rows-fr grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-1 p-1">
        {screens
          .filter(({ id }) => isShown(id))
          .map(({ id, user, stream, isRemote }) => (
            <PopoutTile
              key={id}
              id={id}
              remoteId={user.id}
              name={t('screenOf', { name: getRenderedUsername(user) })}
              stream={stream}
              kind={StreamKind.SCREEN}
              isRemote={isRemote}
              isFocused={shownId === id}
              onToggleFocus={toggleFocus}
            />
          ))}
        {externals
          .filter(({ id }) => isShown(id))
          .map(({ id, streamId, title, stream }) => (
            <PopoutTile
              key={id}
              id={id}
              remoteId={streamId}
              name={title}
              stream={stream}
              kind={StreamKind.EXTERNAL_VIDEO}
              isRemote
              isFocused={shownId === id}
              onToggleFocus={toggleFocus}
            />
          ))}
        {users
          .filter(({ id }) => isShown(`user-${id}`))
          .map((user) => {
            const isOwn = user.id === ownUserId;
            const id = `user-${user.id}`;

            return (
              <PopoutUserTile
                key={id}
                id={id}
                userId={user.id}
                name={getRenderedUsername(user)}
                stream={
                  isOwn
                    ? localVideoStream
                    : remoteUserStreams[user.id]?.[StreamKind.VIDEO]
                }
                isRemote={!isOwn}
                isFocused={shownId === id}
                onToggleFocus={toggleFocus}
              />
            );
          })}
      </div>
      <PopoutControls channelId={channelId} />
    </div>
  );
});

const VoicePopout = memo(() => {
  const popout = useVoicePopout();
  const channelId = useCurrentVoiceChannelId();

  useEffect(() => {
    if (channelId === undefined) closeVoicePopout();
  }, [channelId]);

  useEffect(() => {
    // the window would stay behind without anything that draws into it
    window.addEventListener('pagehide', closeVoicePopout);

    return () => {
      window.removeEventListener('pagehide', closeVoicePopout);
      closeVoicePopout();
    };
  }, []);

  if (!popout || channelId === undefined) return null;

  return createPortal(
    <VoicePopoutContent channelId={channelId} />,
    popout.document.body
  );
});

export { VoicePopout };
