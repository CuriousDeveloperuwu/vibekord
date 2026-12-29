import { CompactVoiceBar } from '@/components/channel-view/voice/compact-voice-bar';
import { MainContentContext } from '@/components/content-header/context';
import { MainContentLayout } from '@/components/content-header/main-content-layout';
import { LeftSidebar } from '@/components/left-sidebar';
import { ModViewSheet } from '@/components/mod-view-sheet';
import { PluginPopouts } from '@/components/plugin-popouts';
import { Protect } from '@/components/protect';
import { RightSidebar } from '@/components/right-sidebar';
import { ThreadSidebar } from '@/components/thread-sidebar';
import { VoiceChatSidebar } from '@/components/voice-chat-sidebar';
import { VoiceProvider } from '@/components/voice-provider';
import {
  closeThreadSidebar,
  closeVoiceChatSidebar,
  setSelectedDmChannelId,
  setSelectedThread
} from '@/features/app/actions';
import {
  useSelectedDmChannelId,
  useSelectedThread,
  useStartOnChannelList,
  useThreadSidebar,
  useVoiceChatSidebar
} from '@/features/app/hooks';
import { setActivePluginPage, setDmsOpen } from '@/features/server/actions';
import { setSelectedChannelId } from '@/features/server/channels/actions';
import { useSelectedChannelId } from '@/features/server/channels/hooks';
import {
  useActivePluginPage,
  useDmsOpen,
  useIsNothingOpen,
  usePublicServerSettings,
  useVisiblePluginSlotEntries
} from '@/features/server/hooks';
import { setSharedServicesOpen } from '@/features/server/shared-services/actions';
import { useSharedServicesOpen } from '@/features/server/shared-services/hooks';
import { setThreadsOpen } from '@/features/server/threads/actions';
import { useThreadsOpen } from '@/features/server/threads/hooks';
import {
  getLocalStorageItemBool,
  LocalStorageKey,
  setLocalStorageItemBool
} from '@/helpers/storage';
import { useKeyboardHeight } from '@/hooks/use-keyboard-height';
import { useSwipeGestures } from '@/hooks/use-swipe-gestures';
import { cn } from '@/lib/utils';
import { Permission, PluginSlot, TestId } from '@sharkord/shared';
import { MEDIA_QUERY, useBackGuard, useMediaQuery } from '@sharkord/ui';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ContentWrapper } from './content-wrapper';
import { PreventBrowser } from './prevent-browser';
import { usePluginSidebarState } from './use-plugin-sidebar-state';

const ServerView = memo(() => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobileUsersOpen, setIsMobileUsersOpen] = useState(false);
  const [isHomeOpen, setIsHomeOpen] = useState(false);
  const [isDesktopRightSidebarOpen, setIsDesktopRightSidebarOpen] = useState(
    getLocalStorageItemBool(LocalStorageKey.RIGHT_SIDEBAR_STATE, true)
  );
  const dmsOpen = useDmsOpen();
  const selectedDmChannelId = useSelectedDmChannelId();
  const publicSettings = usePublicServerSettings();
  const previousServerChannelIdRef = useRef<number | undefined>(undefined);
  const { isOpen: isThreadSidebarOpen } = useThreadSidebar();
  const { isOpen: isVoiceChatOpen } = useVoiceChatSidebar();
  const selectedChannelId = useSelectedChannelId();
  const selectedThread = useSelectedThread();
  const isLargeScreen = useMediaQuery(MEDIA_QUERY.lg);
  const startOnChannelList = useStartOnChannelList();
  const isNothingOpen = useIsNothingOpen();
  const threadsOpen = useThreadsOpen();
  const sharedServicesOpen = useSharedServicesOpen();
  const hasHomeScreen =
    useVisiblePluginSlotEntries(PluginSlot.HOME_SCREEN).length > 0;
  const isPhone = !useMediaQuery(MEDIA_QUERY.md);
  const isChannelListHome =
    isNothingOpen &&
    (dmsOpen ||
      threadsOpen ||
      !hasHomeScreen ||
      (startOnChannelList && !isHomeOpen));
  const activePluginPage = useActivePluginPage();

  // whatever is picked in a drawer (a channel, a plugin page, or a dm from a member's card) replaces the
  // content behind it, so the drawers have to get out of the way for it to be seen
  const navigationKey = `${selectedChannelId}:${selectedDmChannelId}:${selectedThread?.parentMessageId}:${activePluginPage?.pluginId}:${activePluginPage?.pageId}:${JSON.stringify(activePluginPage?.params)}:${sharedServicesOpen}`;
  const [prevNavigationKey, setPrevNavigationKey] = useState(navigationKey);

  if (navigationKey !== prevNavigationKey) {
    setPrevNavigationKey(navigationKey);
    setIsMobileMenuOpen(false);
    setIsMobileUsersOpen(false);

    if (!isNothingOpen) {
      setIsHomeOpen(false);
    }
  }

  const handleRightSidebarToggle = useCallback(() => {
    if (!isLargeScreen) {
      setIsMobileUsersOpen((prev) => !prev);

      return;
    }

    setIsDesktopRightSidebarOpen((prev) => !prev);
    setLocalStorageItemBool(
      LocalStorageKey.RIGHT_SIDEBAR_STATE,
      !isDesktopRightSidebarOpen
    );
  }, [isDesktopRightSidebarOpen, isLargeScreen]);

  const handleOpenChannelList = useCallback(() => {
    setIsMobileUsersOpen(false);
    setIsMobileMenuOpen(true);
  }, []);

  const handleOpenHome = useCallback(() => {
    setIsHomeOpen(true);
    setIsMobileMenuOpen(false);
  }, []);

  const handleCloseMobileMenu = useCallback(() => {
    setIsMobileMenuOpen(false);
  }, []);

  const handleCloseMobileUsers = useCallback(() => {
    setIsMobileUsersOpen(false);
  }, []);

  const handleSwipeRight = useCallback(() => {
    if (isMobileMenuOpen || isMobileUsersOpen) {
      setIsMobileMenuOpen(false);
      setIsMobileUsersOpen(false);
      return;
    }

    setIsMobileMenuOpen(true);
  }, [isMobileMenuOpen, isMobileUsersOpen]);

  const handleSwipeLeft = useCallback(() => {
    if (isMobileMenuOpen || isMobileUsersOpen) {
      setIsMobileMenuOpen(false);
      setIsMobileUsersOpen(false);

      return;
    }

    setIsMobileUsersOpen(true);
  }, [isMobileMenuOpen, isMobileUsersOpen]);

  const handleBack = useCallback(() => {
    if (isMobileMenuOpen || isMobileUsersOpen) {
      setIsMobileMenuOpen(false);
      setIsMobileUsersOpen(false);
      return;
    }

    if (isThreadSidebarOpen) closeThreadSidebar();
    else if (isVoiceChatOpen) closeVoiceChatSidebar();
    else if (activePluginPage) setActivePluginPage(undefined);
    else if (selectedThread) setSelectedThread(undefined);
    else if (selectedDmChannelId) setSelectedDmChannelId(undefined);
    else if (dmsOpen) setDmsOpen(false);
    else if (threadsOpen) setThreadsOpen(false);
    else if (sharedServicesOpen) setSharedServicesOpen(false);
    else if (selectedChannelId) setSelectedChannelId(undefined);
    else setIsHomeOpen(false);
  }, [
    isMobileMenuOpen,
    isMobileUsersOpen,
    isThreadSidebarOpen,
    isVoiceChatOpen,
    activePluginPage,
    selectedThread,
    selectedDmChannelId,
    dmsOpen,
    threadsOpen,
    sharedServicesOpen,
    selectedChannelId
  ]);

  useBackGuard(
    isPhone &&
      (isMobileMenuOpen ||
        isMobileUsersOpen ||
        dmsOpen ||
        threadsOpen ||
        isHomeOpen ||
        !isNothingOpen),
    handleBack
  );
  useKeyboardHeight();

  const mainContent = useMemo(
    () => ({
      onOpenChannelList: handleOpenChannelList,
      onToggleMembers: handleRightSidebarToggle,
      isMembersOpen: isLargeScreen
        ? isDesktopRightSidebarOpen
        : isMobileUsersOpen
    }),
    [
      handleOpenChannelList,
      handleRightSidebarToggle,
      isLargeScreen,
      isDesktopRightSidebarOpen,
      isMobileUsersOpen
    ]
  );

  usePluginSidebarState({
    isMobileMenuOpen,
    isChannelListHome,
    rightSidebarOpen: mainContent.isMembersOpen
  });

  const isDrawerOpen =
    (isPhone && isMobileMenuOpen) || (!isLargeScreen && isMobileUsersOpen);

  useEffect(() => {
    document.documentElement.toggleAttribute(
      'data-mobile-drawer',
      isDrawerOpen
    );

    return () => document.documentElement.removeAttribute('data-mobile-drawer');
  }, [isDrawerOpen]);

  const swipeHandlers = useSwipeGestures({
    onSwipeRight: handleSwipeRight,
    onSwipeLeft: handleSwipeLeft
  });

  useEffect(() => {
    if (publicSettings?.directMessagesEnabled === false && dmsOpen) {
      setDmsOpen(false);

      if (previousServerChannelIdRef.current) {
        setSelectedChannelId(previousServerChannelIdRef.current);
      }
    }
  }, [publicSettings?.directMessagesEnabled, dmsOpen]);

  return (
    <VoiceProvider>
      <div
        data-testid={TestId.SERVER_VIEW}
        className="flex h-[var(--app-height,100dvh)] flex-col bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] text-foreground"
        {...swipeHandlers}
      >
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <PreventBrowser />
          <PluginPopouts />

          {isMobileMenuOpen && (
            <div
              className="md:hidden fixed inset-0 bg-black/50 z-30"
              onClick={handleCloseMobileMenu}
            />
          )}

          {isMobileUsersOpen && (
            <div
              className="lg:hidden fixed inset-0 bg-black/50 z-30"
              onClick={handleCloseMobileUsers}
            />
          )}

          <LeftSidebar
            onOpenHome={handleOpenHome}
            className={cn(
              'md:relative md:flex fixed inset-0 left-0 h-full max-w-[85vw] md:max-w-none z-40 md:z-0 transition-transform duration-300 ease-in-out max-md:pt-[env(safe-area-inset-top)] max-md:pl-[env(safe-area-inset-left)]',
              isChannelListHome
                ? 'max-w-none max-md:w-full!'
                : 'phone-landscape:w-[36rem]!',
              isMobileMenuOpen || isChannelListHome
                ? 'translate-x-0'
                : '-translate-x-full md:translate-x-0'
            )}
          />

          <MainContentContext.Provider value={mainContent}>
            <MainContentLayout>
              <CompactVoiceBar />
              <ContentWrapper
                isDmMode={dmsOpen}
                selectedDmChannelId={selectedDmChannelId}
              />
            </MainContentLayout>
          </MainContentContext.Provider>

          <VoiceChatSidebar />

          <ThreadSidebar isOpen={isThreadSidebarOpen} />

          <RightSidebar
            className={cn(
              'fixed top-0 bottom-0 right-0 h-full max-w-[85vw] lg:max-w-none z-40',
              'lg:relative lg:z-0 max-lg:pt-[env(safe-area-inset-top)] max-lg:pr-[env(safe-area-inset-right)]',
              isMobileUsersOpen
                ? 'translate-x-0 lg:translate-x-0'
                : 'translate-x-full lg:translate-x-0'
            )}
            isOpen={isMobileUsersOpen || isDesktopRightSidebarOpen}
          />

          <Protect permission={Permission.MANAGE_USERS}>
            <ModViewSheet />
          </Protect>
        </div>
      </div>
    </VoiceProvider>
  );
});

export { ServerView };
