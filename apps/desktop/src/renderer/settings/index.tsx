import { SettingsLayout, type TSettingsEntry } from '@sharkord/ui';
import {
  Camera,
  Headphones,
  Keyboard,
  Monitor,
  RefreshCw,
  SlidersHorizontal
} from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  TAllowedLinkScheme,
  TDesktopSettings,
  TServer,
  TSettingsTab
} from '../../shared/types';
import { GeneralSettings } from './general-settings';
import { GlobalMediaSettings } from './global-media-settings';
import { ShortcutsSettings } from './shortcuts-settings';
import { UpdatesSettings } from './updates-settings';

type TSettingsPageProps = {
  settings: TDesktopSettings;
  servers: TServer[];
  allowedLinkSchemes: TAllowedLinkScheme[];
  tab: TSettingsTab;
  onClose: () => void;
};

const SettingsPage = memo(
  ({
    settings,
    servers,
    allowedLinkSchemes,
    tab,
    onClose
  }: TSettingsPageProps) => {
    const { t } = useTranslation();
    const [selectedId, setSelectedId] = useState<string>(tab);

    useEffect(() => {
      setSelectedId(tab);
    }, [tab]);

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
          id: 'updates',
          label: t('settings.updates'),
          icon: RefreshCw,
          content: <UpdatesSettings settings={settings} />
        }
      ],
      [t, settings, servers, allowedLinkSchemes]
    );

    const selectedEntry =
      entries.find((entry) => entry.id === selectedId) ?? entries[0];

    return (
      <SettingsLayout
        title={t('settings.title')}
        entries={entries}
        selectedId={selectedEntry.id}
        onSelect={setSelectedId}
        onClose={onClose}
      >
        {selectedEntry.content}
      </SettingsLayout>
    );
  }
);

export { SettingsPage };
