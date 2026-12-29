import { SettingsLayout, type TSettingsEntry } from '@sharkord/ui';
import {
  Bell,
  Camera,
  CircleUser,
  Command,
  Headphones,
  Keyboard,
  KeyRound,
  MessagesSquare,
  Monitor,
  MonitorSmartphone,
  Package,
  Palette,
  RefreshCw,
  Server,
  SlidersHorizontal,
  Trash2,
  User,
  type LucideIcon
} from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react';
import { useTranslation } from 'react-i18next';
import type { TServersState, TSettingsTab } from '../../shared/types';
import { AppearanceSettings } from './appearance-settings';
import { GeneralSettings } from './general-settings';
import { GlobalMediaSettings } from './global-media-settings';
import { ServerSettings } from './server-settings';
import { ShortcutsSettings } from './shortcuts-settings';
import { StreamingExtras } from './streaming-extras';
import { UpdatesSettings } from './updates-settings';
import { VoiceExtras } from './voice-extras';

type TSettingsPageProps = Pick<
  TServersState,
  | 'settings'
  | 'servers'
  | 'allowedLinkSchemes'
  | 'tunnelAllowedIds'
  | 'tunnels'
  | 'sharedServicesAllowedIds'
  | 'sharedServices'
  | 'settingsMode'
  | 'settingsEntries'
  | 'settingsPaneIds'
  | 'statuses'
> & {
  tab: TSettingsTab;
  selectedServerId: string | null;
  onClose: () => void;
};

type TPaneEntry = {
  id: string;
  label: string;
  icon: LucideIcon;
  mode: TServersState['settingsMode'];
  section: string | null;
  // names a server, unlike settings that are the same everywhere
  isServerEntry: boolean;
};

const getInitialEntryId = (
  tab: TSettingsTab,
  mode: TServersState['settingsMode']
) => {
  if (tab !== 'server') return tab;

  return mode === 'admin' ? 'administration' : 'profile';
};

const SettingsPage = memo(
  ({
    settings,
    servers,
    allowedLinkSchemes,
    tunnelAllowedIds,
    tunnels,
    sharedServicesAllowedIds,
    sharedServices,
    tab,
    selectedServerId,
    settingsMode,
    settingsEntries,
    settingsPaneIds,
    statuses,
    onClose
  }: TSettingsPageProps) => {
    const { t } = useTranslation();
    const [selectedId, setSelectedId] = useState<string>(() =>
      getInitialEntryId(tab, settingsMode)
    );
    const [serverSelection, setServerSelection] = useState(selectedServerId);
    const server =
      servers.find(({ id }) => id === serverSelection) ?? servers[0];
    const offered = server && settingsEntries[server.id];
    // a server with its own interface brings its own list of account settings
    const hasOwnList =
      !!server && statuses[server.id] === 'connected' && !offered;

    // original Sharkord interfaces only show settings on their own page
    const canShowPanes =
      !hasOwnList || (!!server && settingsPaneIds.includes(server.id));

    const panes = useMemo<TPaneEntry[]>(() => {
      if (!server || !canShowPanes) return [];

      const appPane = (id: string, label: string, icon: LucideIcon) => ({
        id,
        label,
        icon,
        mode: 'account' as const,
        section: id,
        isServerEntry: false
      });
      const serverPane = (id: string, label: string, icon: LucideIcon) => ({
        ...appPane(id, label, icon),
        isServerEntry: true
      });
      const administration = {
        ...serverPane('administration', t('settings.server'), Server),
        mode: 'admin' as const
      };

      if (hasOwnList) {
        return [
          {
            ...serverPane('profile', t('settings.account'), CircleUser),
            section: null
          },
          { ...administration, section: null }
        ];
      }

      return [
        appPane('hotkeys', t('settings.hotkeys'), Keyboard),
        appPane('notifications', t('settings.notifications'), Bell),
        appPane('others', t('settings.chat'), MessagesSquare),
        serverPane('profile', t('settings.profile'), User),
        serverPane('password', t('settings.password'), KeyRound),
        serverPane('sessions', t('settings.sessions'), MonitorSmartphone),
        ...(offered?.plugins ?? []).map(({ id, name }) =>
          serverPane(`plugin-${id}`, name, Package)
        ),
        ...(offered?.canAdminister ? [administration] : []),
        serverPane('delete-account', t('settings.deleteAccount'), Trash2)
      ];
    }, [t, server, offered, hasOwnList, canShowPanes]);

    const selectedPane = panes.find(({ id }) => id === selectedId);

    const handleSelect = useCallback(
      async (id: string) => {
        if (id === selectedId) return;
        if (
          selectedPane &&
          !(await window.desktop.confirmLeaveServerSettings())
        )
          return;

        setSelectedId(id);
      },
      [selectedId, selectedPane]
    );

    useEffect(() => {
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && !event.defaultPrevented) onClose();
      };

      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    const entries = useMemo<TSettingsEntry[]>(() => {
      const app = (
        id: string,
        label: string,
        icon: LucideIcon,
        content: ReactNode
      ) => ({ id, label, icon, content, group: t('settings.app') });
      const paneEntries = (isServerEntry: boolean) =>
        panes
          .filter((pane) => pane.isServerEntry === isServerEntry)
          .map(({ id, label, icon }) => ({
            id,
            label,
            icon,
            content: null,
            group: isServerEntry ? server?.name : t('settings.app')
          }));

      return [
        app(
          'general',
          t('settings.general'),
          SlidersHorizontal,
          <GeneralSettings
            settings={settings}
            servers={servers}
            allowedLinkSchemes={allowedLinkSchemes}
            tunnelAllowedIds={tunnelAllowedIds}
            tunnels={tunnels}
            sharedServicesAllowedIds={sharedServicesAllowedIds}
            sharedServices={sharedServices}
          />
        ),
        app(
          'appearance',
          t('settings.appearance'),
          Palette,
          <AppearanceSettings settings={settings} />
        ),
        app(
          'voice-audio',
          'Voice & Audio',
          Headphones,
          <>
            <GlobalMediaSettings
              key="voice"
              settings={settings}
              servers={servers}
              section="voice"
            />
            <VoiceExtras settings={settings} />
          </>
        ),
        app(
          'camera-streaming',
          'Camera',
          Camera,
          <GlobalMediaSettings
            key="camera"
            settings={settings}
            servers={servers}
            section="camera"
          />
        ),
        app(
          'streaming',
          'Streaming',
          Monitor,
          <>
            <GlobalMediaSettings
              key="streaming"
              settings={settings}
              servers={servers}
              section="streaming"
            />
            <StreamingExtras settings={settings} />
          </>
        ),
        ...paneEntries(false),
        app(
          'shortcuts',
          t('settings.shortcuts'),
          Command,
          <ShortcutsSettings />
        ),
        app(
          'updates',
          t('settings.updates'),
          RefreshCw,
          <UpdatesSettings settings={settings} />
        ),
        ...paneEntries(true)
      ];
    }, [
      t,
      settings,
      servers,
      allowedLinkSchemes,
      tunnelAllowedIds,
      tunnels,
      sharedServicesAllowedIds,
      sharedServices,
      panes,
      server?.name
    ]);

    const selectedEntry =
      entries.find((entry) => entry.id === selectedId) ?? entries[0]!;
    // the entry of a pane may only appear once its server has connected
    const pane =
      selectedPane ??
      (selectedId === 'administration' && server && canShowPanes
        ? {
            mode: 'admin' as const,
            section: 'administration',
            isServerEntry: true
          }
        : undefined);

    return (
      <SettingsLayout
        title={t('settings.title')}
        entries={entries}
        selectedId={pane ? selectedId : selectedEntry.id}
        contentKey={pane ? 'server' : undefined}
        onSelect={handleSelect}
        fillContent={!!pane}
        onClose={onClose}
      >
        {pane && server ? (
          <ServerSettings
            server={server}
            servers={servers}
            showServer={pane.isServerEntry}
            mode={pane.mode}
            section={pane.section}
            status={statuses[server.id]}
            onSelectServer={setServerSelection}
          />
        ) : (
          selectedEntry.content
        )}
      </SettingsLayout>
    );
  }
);

export { SettingsPage };
