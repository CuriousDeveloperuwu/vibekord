import {
  PluginMenu,
  type TPluginMenu
} from '@/components/context-menus/plugin-menu';
import { useUserById } from '@/features/server/users/hooks';
import {
  MEDIA_QUERY,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useMediaQuery
} from '@sharkord/ui';
import { memo } from 'react';
import { UserPopoverContent } from './user-popover-content';

type TUserPopoverProps = {
  userId: number;
  voiceChannelId?: number;
  children: React.ReactNode;
  menu?: TPluginMenu;
};

const UserPopover = memo((props: TUserPopoverProps) => {
  const { userId, voiceChannelId, children, menu } = props;
  const user = useUserById(userId);
  const isWideScreen = useMediaQuery(MEDIA_QUERY.md);

  if (!user) return <>{children}</>;

  return (
    <Popover>
      <PluginMenu menu={menu}>
        <PopoverTrigger asChild>{children}</PopoverTrigger>
      </PluginMenu>
      <PopoverContent
        className="w-80 p-0"
        align="start"
        side={isWideScreen ? 'right' : 'bottom'}
      >
        <UserPopoverContent userId={userId} voiceChannelId={voiceChannelId} />
      </PopoverContent>
    </Popover>
  );
});

UserPopover.displayName = 'UserPopover';

export { UserPopover };
