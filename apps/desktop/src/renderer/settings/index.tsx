import { SettingsLayout, type TSettingsEntry } from '@sharkord/ui';
import {
  Camera,
  Headphones,
  Keyboard,
  Monitor,
  RefreshCw,
  Server,
  SlidersHorizontal
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  TAllowedLinkScheme,
  TDesktopSettings,
  TServer,
  TServersState,
  TSettingsTab
} from '../../shared/types';
import { GeneralSettings } from './general-settings';
import { GlobalMediaSettings } from './global-media-settings';
import { ServerSettings } from './server-settings';
import { ShortcutsSettings } from './shortcuts-settings';
import { UpdatesSettings } from './updates-settings';

type TSettingsPageProps = {
  settings: TDesktopSettings;
  servers: TServer[];
  allowedLinkSchemes: TAllowedLinkScheme[];
  tab: TSettingsTab;
  selectedServerId: string | null;
  settingsMode: TServersState['settingsMode'];
  statuses: TServersState['statuses'];
  onClose: () => void;
};

const SettingsPage = memo(
  ({
    settings,
    servers,
    allowedLinkSchemes,
    tab,
    selectedServerId,
    settingsMode,
    statuses,
    onClose
  }: TSettingsPageProps) => {
    const { t } = useTranslation();
    const [selectedId, setSelectedId] = useState<string>(tab);

    const [serverSelection, setServerSelection] = useState<string | null>(null);

    const handleSelect = useCallback(
      async (id: string) => {
        if (id === selectedId) return;
        if (
          selectedId === 'server' &&
          !(await window.desktop.confirmLeaveServerSettings())
        )
          return;

        setSelectedId(id);
      },
      [selectedId]
    );

    useEffect(() => {
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && !event.defaultPrevented) onClose();
      };

      document.addEventListener('keydown', handleKeyDown);
      return () => document.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    const entries = useMemo<TSettingsEntry[]>(
      () => [
        {
          id: 'general',
          label: t('settings.general'),
          icon: SlidersHorizontal,
          content: (
            <GeneralSettings
              settings={settings}
              servers={servers}
              allowedLinkSchemes={allowedLinkSchemes}
            />
          )
        },
        {
          id: 'voice-audio',
          label: 'Voice & Audio',
          icon: Headphones,
          content: (
            <GlobalMediaSettings
              key="voice"
              settings={settings}
              servers={servers}
              section="voice"
            />
          )
        },
        {
          id: 'camera-streaming',
          label: 'Camera',
          icon: Camera,
          content: (
            <GlobalMediaSettings
              key="camera"
              settings={settings}
              servers={servers}
              section="camera"
            />
          )
        },
        {
          id: 'streaming',
          label: 'Streaming',
          icon: Monitor,
          content: (
            <GlobalMediaSettings
              key="streaming"
              settings={settings}
              servers={servers}
              section="streaming"
            />
          )
        },
        {
          id: 'shortcuts',
          label: t('settings.shortcuts'),
          icon: Keyboard,
          content: <ShortcutsSettings />
        },
        {
          id: 'server',
          label: t('settings.server'),
          icon: Server,
          content: (
            <ServerSettings
              servers={servers}
              selectedServerId={serverSelection ?? selectedServerId}
              onSelectServer={setServerSelection}
              initialMode={serverSelection === null ? settingsMode : 'account'}
              statuses={statuses}
            />
          )
        },
        {
          id: 'updates',
          label: t('settings.updates'),
          icon: RefreshCw,
          content: <UpdatesSettings settings={settings} />
        }
      ],
      [
        t,
        settings,
        servers,
        allowedLinkSchemes,
        selectedServerId,
        serverSelection,
        settingsMode,
        statuses
      ]
    );

    const selectedEntry =
      entries.find((entry) => entry.id === selectedId) ?? entries[0];

    return (
      <SettingsLayout
        title={t('settings.title')}
        entries={entries}
        selectedId={selectedEntry.id}
        onSelect={handleSelect}
        fillContent={selectedEntry.id === 'server'}
        onClose={onClose}
      >
        {selectedEntry.content}
      </SettingsLayout>
    );
  }
);

export { SettingsPage };
