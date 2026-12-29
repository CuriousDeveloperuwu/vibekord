import { LANGUAGE_PREFERENCE, THEME_PREFERENCE } from '@sharkord/shared';
import { applyThemePreset, cn } from '@sharkord/ui';
import { memo, useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { detectLanguage } from '../shared/detect-language';
import type { TServersState } from '../shared/types';
import { AddServerForm } from './add-server-form';
import { i18n } from './i18n';
import { ServerPlaceholder } from './server-placeholder';
import { ServerRail } from './server-rail';
import { SettingsPage } from './settings';
import { SourcePicker } from './source-picker';

const App = memo(() => {
  const [state, setState] = useState<TServersState | null>(null);

  useEffect(() => {
    let isPushed = false;

    const unsubscribe = window.desktop.onStateChange((pushed) => {
      isPushed = true;

      setState(pushed);
    });

    window.desktop
      .getState()
      .then((initial) => {
        if (!isPushed) {
          setState(initial);
        }
      })
      .catch(console.error);

    return unsubscribe;
  }, []);

  const preferences = state?.settings.clientPreferences;
  const theme = preferences?.[THEME_PREFERENCE];
  const language = preferences?.[LANGUAGE_PREFERENCE];

  useLayoutEffect(() => {
    applyThemePreset(document.documentElement, theme);
  }, [theme]);

  useEffect(() => {
    const next = language ?? detectLanguage(navigator.languages);

    if (next !== i18n.language) i18n.changeLanguage(next).catch(console.error);
  }, [language]);

  const handleSelect = useCallback((id: string) => {
    window.desktop.selectServer(id);
  }, []);

  const handleRemove = useCallback((id: string) => {
    window.desktop.removeServer(id);
  }, []);

  const handleAdd = useCallback(() => {
    window.desktop.setAdding(true);
  }, []);

  const handleCancelAdd = useCallback(() => {
    window.desktop.setAdding(false);
  }, []);

  const handleCloseSettings = useCallback(() => {
    window.desktop.setSettingsOpen(false);
  }, []);

  const handleOpenSettings = useCallback(() => {
    window.desktop.setSettingsOpen(true);
  }, []);

  const handleHideRail = useCallback(() => {
    window.desktop.setRailHidden(true);
  }, []);

  if (!state) {
    return null;
  }

  const {
    servers,
    selectedId,
    adding,
    pendingAddress,
    settingsOpen,
    settingsTab,
    settingsRequest,
    settingsMode,
    settingsEntries,
    settingsPaneIds,
    settings,
    railVisible,
    unread,
    vibekordServers,
    statuses,
    allowedLinkSchemes,
    tunnelAllowedIds,
    tunnels,
    sharedServicesAllowedIds,
    sharedServices
  } = state;
  const hasServers = servers.length > 0;
  const showForm = !settingsOpen && (adding || !hasServers);
  const selectedServer = servers.find(({ id }) => id === selectedId);
  const selectedStatus = selectedServer
    ? statuses[selectedServer.id]
    : undefined;
  const isSelectedUnloaded =
    selectedStatus === 'loading' || selectedStatus === 'error';
  const showPlaceholder =
    !settingsOpen && !showForm && !!selectedServer && isSelectedUnloaded;
  const mainClass = cn(
    'flex flex-1 items-center justify-center',
    (showForm || showPlaceholder) && 'bg-background'
  );

  return (
    <div className="flex h-screen">
      {railVisible && (
        <ServerRail
          servers={servers}
          selectedId={selectedId}
          unread={unread}
          statuses={statuses}
          vibekordServers={vibekordServers}
          onSelect={handleSelect}
          onRemove={handleRemove}
          onAdd={handleAdd}
          onHide={handleHideRail}
          onOpenSettings={handleOpenSettings}
        />
      )}
      {settingsOpen ? (
        <main className="min-w-0 flex-1">
          <SettingsPage
            key={settingsRequest}
            settings={settings}
            servers={servers}
            allowedLinkSchemes={allowedLinkSchemes}
            tunnelAllowedIds={tunnelAllowedIds}
            tunnels={tunnels}
            sharedServicesAllowedIds={sharedServicesAllowedIds}
            sharedServices={sharedServices}
            tab={settingsTab}
            selectedServerId={selectedId}
            settingsMode={settingsMode}
            settingsEntries={settingsEntries}
            settingsPaneIds={settingsPaneIds}
            statuses={statuses}
            onClose={handleCloseSettings}
          />
        </main>
      ) : (
        <main className={mainClass}>
          {showForm && (
            <AddServerForm
              key={pendingAddress ?? ''}
              initialInput={pendingAddress}
              canCancel={hasServers}
              onCancel={handleCancelAdd}
            />
          )}
          {showPlaceholder && selectedServer && (
            <ServerPlaceholder
              server={selectedServer}
              failed={selectedStatus === 'error'}
            />
          )}
        </main>
      )}
      <SourcePicker />
    </div>
  );
});

export { App };
