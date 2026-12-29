import { ResizableSidebar } from '@/components/resizable-sidebar';
import { setSelectedChannelId } from '@/features/server/channels/actions';
import {
  useDmsOpen,
  usePublicServerSettings,
  useServerName
} from '@/features/server/hooks';
import { useThreadsOpen } from '@/features/server/threads/hooks';
import { getClientAssetUrl } from '@/helpers/bundled-client';
import { LocalStorageKey } from '@/helpers/storage';
import { cn } from '@/lib/utils';
import { useVibekordConnection } from '@/lib/vibekord-connection';
import { TestId } from '@sharkord/shared';
import { VibekordHandshakeBadge } from '@sharkord/ui';
import { memo, useCallback } from 'react';
import { Categories } from './categories';
import { DirectMessages } from './direct-messages';
import { DmButton } from './direct-messages/dm-button';
import { useFollowVoiceMove, useRestoreLastSelectedChannel } from './hooks';
import { PluginButtons } from './plugin-buttons';
import { ServerDropdownMenu } from './server-dropdown';
import { SharedServicesButton } from './shared-services-button';
import { Threads } from './threads';
import { ThreadsButton } from './threads/threads-button';
import { UserControl } from './user-control';
import { VoiceControl } from './voice-control';

const MIN_WIDTH = 200;
const MAX_WIDTH = 400;
const DEFAULT_WIDTH = 288; // w-72 = 288px

type TLeftSidebarProps = {
  className?: string;
  onOpenHome?: () => void;
};

const LeftSidebar = memo(({ className, onOpenHome }: TLeftSidebarProps) => {
  const serverName = useServerName();
  const vibekord = useVibekordConnection();
  const dmsOpen = useDmsOpen();
  const threadsOpen = useThreadsOpen();
  const publicSettings = usePublicServerSettings();

  const handleServerNameClick = useCallback(() => {
    setSelectedChannelId(undefined);
    onOpenHome?.();
  }, [onOpenHome]);

  useRestoreLastSelectedChannel();
  useFollowVoiceMove();

  let content = <Categories />;

  if (threadsOpen) {
    content = <Threads />;
  } else if (dmsOpen) {
    content = <DirectMessages />;
  }

  return (
    <ResizableSidebar
      storageKey={LocalStorageKey.LEFT_SIDEBAR_WIDTH}
      minWidth={MIN_WIDTH}
      maxWidth={MAX_WIDTH}
      defaultWidth={DEFAULT_WIDTH}
      edge="right"
      className={cn('h-full', className)}
      data-testid={TestId.LEFT_SIDEBAR}
    >
      <div className="flex w-full justify-between h-12 items-center border-b border-border px-4">
        <div className="flex min-w-0 items-center gap-1.5">
          <h2
            className="font-semibold text-foreground truncate cursor-pointer"
            onClick={handleServerNameClick}
            data-testid={TestId.LEFT_SIDEBAR_SERVER_NAME}
          >
            {serverName}
          </h2>
          {vibekord && (
            <VibekordHandshakeBadge
              iconSrc={getClientAssetUrl('icon-192.png')}
            />
          )}
        </div>
        <div>
          <ServerDropdownMenu />
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col phone-landscape:flex-row">
        <div className="shrink-0 phone-landscape:w-2/5 phone-landscape:overflow-y-auto phone-landscape:border-r">
          <div className="space-y-0.5 border-b border-border px-2 py-2">
            {publicSettings?.directMessagesEnabled && <DmButton />}
            <ThreadsButton />
            <SharedServicesButton />
          </div>
          <PluginButtons />
        </div>
        <div className="min-w-0 flex-1 overflow-y-auto">{content}</div>
      </div>
      <div className="phone-landscape:flex phone-landscape:flex-row-reverse phone-landscape:*:min-w-0 phone-landscape:*:flex-1">
        <VoiceControl />
        <UserControl />
      </div>
    </ResizableSidebar>
  );
});

export { LeftSidebar };
