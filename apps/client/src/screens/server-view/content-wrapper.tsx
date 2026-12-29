import { TextChannel } from '@/components/channel-view/text';
import { VoiceChannel } from '@/components/channel-view/voice';
import { PopoutPlaceholder } from '@/components/channel-view/voice/popout-placeholder';
import { VoiceHeader } from '@/components/channel-view/voice/voice-header';
import { ContentHeader } from '@/components/content-header';
import { ContentHeaderTitle } from '@/components/content-header/content-header-title';
import { PluginPageIcon } from '@/components/plugin-page-icon';
import { getPageKey } from '@/components/plugin-page-renderer/mounted-pages';
import { PluginPages } from '@/components/plugin-page-renderer/plugin-pages';
import { PluginPopoutButton } from '@/components/plugin-page-renderer/popout-button';
import { useExpandedPage } from '@/components/plugin-page-renderer/use-expanded-page';
import { PluginSlotRenderer } from '@/components/plugin-slot-renderer';
import { SharedServices } from '@/components/shared-services';
import { ThreadContent } from '@/components/thread-sidebar/thread-content';
import { setSelectedThread } from '@/features/app/actions';
import { useSelectedThread } from '@/features/app/hooks';
import { setSelectedChannelId } from '@/features/server/channels/actions';
import {
  useIsCurrentVoiceChannelSelected,
  useSelectedChannelId,
  useSelectedChannelType
} from '@/features/server/channels/hooks';
import { useActiveSidebarPluginPage } from '@/features/server/hooks';
import { useSharedServicesOpen } from '@/features/server/shared-services/hooks';
import { useThreadsOpen } from '@/features/server/threads/hooks';
import { useVoicePopout } from '@/helpers/voice-popout';
import { ChannelType, PluginSlot } from '@sharkord/shared';
import { IconButton, Tooltip, useBackGuard } from '@sharkord/ui';
import { Maximize, MessageCircleMore, MessageSquareText } from 'lucide-react';
import { memo, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

type TContentWrapperProps = {
  isDmMode: boolean;
  selectedDmChannelId?: number;
};

type TMainContentProps = TContentWrapperProps & {
  onExpandPage: () => void;
};

const MainContent = memo(
  ({ isDmMode, selectedDmChannelId, onExpandPage }: TMainContentProps) => {
    const { t } = useTranslation();
    const { t: tSidebar } = useTranslation('sidebar');
    const { t: tTopbar } = useTranslation('topbar');
    const activeSidebarPluginPage = useActiveSidebarPluginPage();
    const selectedChannelId = useSelectedChannelId();
    const selectedChannelType = useSelectedChannelType();
    const isPoppedOut = !!useVoicePopout();
    const isOwnVoiceChannel = useIsCurrentVoiceChannelSelected();
    const threadsOpen = useThreadsOpen();
    const sharedServicesOpen = useSharedServicesOpen();
    const selectedThread = useSelectedThread();

    const onCloseThread = useCallback(() => setSelectedThread(undefined), []);

    const isTextChannelBeingShown =
      !activeSidebarPluginPage &&
      !threadsOpen &&
      !isDmMode &&
      selectedChannelType === ChannelType.TEXT;

    useEffect(() => {
      if (!isTextChannelBeingShown) return;

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;

        setSelectedChannelId(undefined);
      };

      window.addEventListener('keydown', handleKeyDown);

      return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isTextChannelBeingShown]);

    if (activeSidebarPluginPage) {
      const { pluginId, icon, label } = activeSidebarPluginPage;

      return (
        <ContentHeader
          actions={
            <>
              <PluginPopoutButton title={label} />
              <Tooltip content={tTopbar('fullscreen')}>
                <IconButton
                  icon={Maximize}
                  variant="ghost"
                  size="sm"
                  onClick={onExpandPage}
                  aria-label={tTopbar('fullscreen')}
                />
              </Tooltip>
            </>
          }
        >
          <ContentHeaderTitle
            icon={<PluginPageIcon pluginId={pluginId} icon={icon} />}
          >
            {label}
          </ContentHeaderTitle>
        </ContentHeader>
      );
    }

    if (sharedServicesOpen) return <SharedServices />;

    let content;

    if (threadsOpen) {
      if (selectedThread) {
        content = (
          <ThreadContent
            key={selectedThread.parentMessageId}
            parentMessageId={selectedThread.parentMessageId}
            channelId={selectedThread.channelId}
            onClose={onCloseThread}
          />
        );
      } else {
        content = (
          <>
            <ContentHeader>
              <ContentHeaderTitle icon={<MessageSquareText />}>
                {tSidebar('threads')}
              </ContentHeaderTitle>
            </ContentHeader>
            <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
              {t('selectThreadPrompt')}
            </div>
          </>
        );
      }

      return content;
    }

    if (isDmMode) {
      if (selectedDmChannelId) {
        content = (
          <TextChannel
            key={selectedDmChannelId}
            channelId={selectedDmChannelId}
          />
        );
      } else {
        content = (
          <>
            <ContentHeader>
              <ContentHeaderTitle icon={<MessageCircleMore />}>
                {tSidebar('directMessages')}
              </ContentHeaderTitle>
            </ContentHeader>
            <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
              {t('selectDmPrompt')}
            </div>
          </>
        );
      }

      return content;
    }

    if (selectedChannelId) {
      if (selectedChannelType === ChannelType.TEXT) {
        content = (
          <TextChannel key={selectedChannelId} channelId={selectedChannelId} />
        );
      } else if (selectedChannelType === ChannelType.VOICE) {
        content = (
          <>
            <VoiceHeader channelId={selectedChannelId} />
            {isPoppedOut && isOwnVoiceChannel ? (
              <PopoutPlaceholder />
            ) : (
              <VoiceChannel
                key={selectedChannelId}
                channelId={selectedChannelId}
              />
            )}
          </>
        );
      }
    } else {
      content = (
        <div className="flex min-h-0 w-full flex-1 flex-col gap-2 overflow-auto">
          <PluginSlotRenderer slotId={PluginSlot.HOME_SCREEN} />
        </div>
      );
    }

    return content;
  }
);

// the pages stay outside of what is swapped, so one that asks for it can outlive its turn
const ContentWrapper = memo((props: TContentWrapperProps) => {
  const activePage = useActiveSidebarPluginPage();
  const { isExpanded, expand, collapse } = useExpandedPage(
    activePage && getPageKey(activePage)
  );

  useBackGuard(isExpanded, collapse);

  return (
    <>
      <MainContent {...props} onExpandPage={expand} />
      <PluginPages isExpanded={isExpanded} onCollapse={collapse} />
    </>
  );
});

export { ContentWrapper };
