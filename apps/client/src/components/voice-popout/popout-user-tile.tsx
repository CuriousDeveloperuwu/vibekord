import { UserAvatar } from '@/components/user-avatar';
import { useIsUserSpeaking } from '@/features/server/voice/hooks';
import { StreamKind } from '@sharkord/shared';
import { memo } from 'react';
import { PopoutTile } from './popout-tile';

type TPopoutUserTileProps = {
  id: string;
  userId: number;
  name: string;
  stream?: MediaStream;
  isRemote: boolean;
  isFocused: boolean;
  onToggleFocus: (id: string) => void;
};

const PopoutUserTile = memo(({ userId, ...props }: TPopoutUserTileProps) => {
  const isSpeaking = useIsUserSpeaking(userId);

  return (
    <PopoutTile
      {...props}
      remoteId={userId}
      kind={StreamKind.VIDEO}
      isSpeaking={isSpeaking}
      fallback={
        <UserAvatar
          userId={userId}
          showStatusBadge={false}
          className="size-14"
        />
      }
    />
  );
});

export { PopoutUserTile };
