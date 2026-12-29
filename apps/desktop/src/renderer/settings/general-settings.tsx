import { diagnosticLevels, isDiagnosticLevel } from '@sharkord/shared';
import { Button, Group, SettingsSection, Switch } from '@sharkord/ui';
import { memo, useCallback, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  TActiveSharedService,
  TActiveTunnel,
  TAllowedLinkScheme,
  TDesktopSettings,
  TServer
} from '../../shared/types';
import { canToggleMenuBar, hasTray, isLinux } from '../platform';
import { FolderSettings } from './folder-settings';
import { SharedServiceSettings } from './shared-service-settings';
import { TrustedLinksSettings } from './trusted-links-settings';
import { TunnelSettings } from './tunnel-settings';

type TGeneralSettingsProps = {
  settings: TDesktopSettings;
  servers: TServer[];
  allowedLinkSchemes: TAllowedLinkScheme[];
  tunnelAllowedIds: string[];
  tunnels: TActiveTunnel[];
  sharedServicesAllowedIds: string[];
  sharedServices: TActiveSharedService[];
};

const GeneralSettings = memo(
  ({
    settings,
    servers,
    allowedLinkSchemes,
    tunnelAllowedIds,
    tunnels,
    sharedServicesAllowedIds,
    sharedServices
  }: TGeneralSettingsProps) => {
    const { t } = useTranslation();
    const [exporting, setExporting] = useState(false);
    const [exportResult, setExportResult] = useState<
      'saved' | 'failed' | undefined
    >();
    const handleDiagnosticLevel = useCallback(
      (event: ChangeEvent<HTMLSelectElement>) => {
        const level = event.currentTarget.value;
        if (isDiagnosticLevel(level))
          window.desktop.updateSettings({ diagnosticLogLevel: level });
      },
      []
    );
    const handleExportDiagnostics = useCallback(async () => {
      setExportResult(undefined);
      setExporting(true);
      try {
        const result = await window.desktop.exportDiagnostics();
        if (result !== 'cancelled') setExportResult(result);
      } catch {
        setExportResult('failed');
      } finally {
        setExporting(false);
      }
    }, []);

    const handleConnectAllChange = useCallback((checked: boolean) => {
      window.desktop.updateSettings({ connectAllOnStartup: checked });
    }, []);

    const handleAutoStartChange = useCallback((checked: boolean) => {
      window.desktop.updateSettings({ autoStart: checked });
    }, []);

    const handleCloseToTrayChange = useCallback((checked: boolean) => {
      window.desktop.updateSettings({ closeToTray: checked });
    }, []);

    const handleStartToTrayChange = useCallback((checked: boolean) => {
      window.desktop.updateSettings({ startToTray: checked });
    }, []);

    const handleDynamicTrayIconChange = useCallback((checked: boolean) => {
      window.desktop.updateSettings({ dynamicTrayIcon: checked });
    }, []);

    const handleSpellcheckChange = useCallback((checked: boolean) => {
      window.desktop.updateSettings({ spellcheck: checked });
    }, []);

    const handleBundledClientChange = useCallback((checked: boolean) => {
      window.desktop.updateSettings({ bundledClient: checked });
    }, []);

    const handleThrottleChange = useCallback((checked: boolean) => {
      window.desktop.updateSettings({ throttleHiddenServers: checked });
    }, []);

    const handleGpuEncodingChange = useCallback((checked: boolean) => {
      window.desktop.updateSettings({ gpuEncoding: checked });
    }, []);

    const handleNvidiaDecodingChange = useCallback((checked: boolean) => {
      window.desktop.updateSettings({ nvidiaDecoding: checked });
    }, []);

    const handleCaptureAllAudioOutputsChange = useCallback(
      (checked: boolean) => {
        window.desktop.updateSettings({ captureAllAudioOutputs: checked });
      },
      []
    );

    const handleGetAppFolder = useCallback(
      () => window.desktop.getAppFolder(),
      []
    );

    const handleOpenAppFolder = useCallback(() => {
      window.desktop.openAppFolder();
    }, []);

    const handleGetLogsFolder = useCallback(
      () => window.desktop.getLogsFolder(),
      []
    );

    const handleOpenLogsFolder = useCallback(() => {
      window.desktop.openLogsFolder();
    }, []);

    const handleTogglePerformanceOverlay = useCallback(() => {
      window.desktop.togglePerformanceOverlay();
    }, []);

    const handleToggleMenuBar = useCallback(() => {
      window.desktop.toggleMenuBar();
    }, []);

    return (
      <>
        <SettingsSection title={t('settings.general')}>
          <Group
            label={t('settings.autoStart')}
            description={t('settings.autoStartDescription')}
          >
            <Switch
              checked={settings.autoStart}
              onCheckedChange={handleAutoStartChange}
            />
          </Group>
          {hasTray && (
            <Group
              label={t('settings.closeToTray')}
              description={t('settings.closeToTrayDescription')}
            >
              <Switch
                checked={settings.closeToTray}
                onCheckedChange={handleCloseToTrayChange}
              />
            </Group>
          )}
          {hasTray && settings.closeToTray && (
            <Group
              label={t('settings.startToTray')}
              description={t('settings.startToTrayDescription')}
            >
              <Switch
                checked={settings.startToTray}
                onCheckedChange={handleStartToTrayChange}
              />
            </Group>
          )}
          {hasTray && (
            <Group
              label={t('settings.dynamicTrayIcon')}
              description={t('settings.dynamicTrayIconDescription')}
            >
              <Switch
                checked={settings.dynamicTrayIcon}
                onCheckedChange={handleDynamicTrayIconChange}
              />
            </Group>
          )}
          <Group
            label={t('settings.connectAllOnStartup')}
            description={t('settings.connectAllOnStartupDescription')}
          >
            <Switch
              checked={settings.connectAllOnStartup}
              onCheckedChange={handleConnectAllChange}
            />
          </Group>
          <Group
            label={t('settings.bundledClient')}
            description={t('settings.bundledClientDescription')}
          >
            <Switch
              checked={settings.bundledClient}
              onCheckedChange={handleBundledClientChange}
            />
          </Group>
          <Group
            label={t('settings.spellcheck')}
            description={t('settings.spellcheckDescription')}
          >
            <Switch
              checked={settings.spellcheck}
              onCheckedChange={handleSpellcheckChange}
            />
          </Group>

          {canToggleMenuBar && (
            <Group
              label={t('settings.menuBar')}
              description={t('settings.menuBarDescription')}
            >
              <Button
                variant="outline"
                className="w-fit"
                onClick={handleToggleMenuBar}
              >
                {t('menu.toggleMenuBar')}
              </Button>
            </Group>
          )}
        </SettingsSection>
        <SettingsSection title={t('settings.performance')}>
          <Group
            label={t('settings.throttleHiddenServers')}
            description={t('settings.throttleHiddenServersDescription')}
          >
            <Switch
              checked={settings.throttleHiddenServers}
              onCheckedChange={handleThrottleChange}
            />
          </Group>
          <Group
            label={t('settings.performanceOverlay')}
            description={t('settings.performanceOverlayDescription')}
          >
            <Button
              variant="outline"
              className="w-fit"
              onClick={handleTogglePerformanceOverlay}
            >
              {t('settings.togglePerformanceOverlay')}
            </Button>
          </Group>
        </SettingsSection>
        <SettingsSection title={t('settings.screenShare')}>
          <Group
            label={t('settings.gpuEncoding')}
            description={t('settings.gpuEncodingDescription')}
          >
            <Switch
              checked={settings.gpuEncoding}
              onCheckedChange={handleGpuEncodingChange}
            />
          </Group>
          {isLinux && (
            <Group
              label={t('settings.nvidiaDecoding')}
              description={t('settings.nvidiaDecodingDescription')}
            >
              <Switch
                checked={settings.nvidiaDecoding ?? false}
                onCheckedChange={handleNvidiaDecodingChange}
              />
            </Group>
          )}
          {isLinux && (
            <Group
              label={t('settings.captureAllAudioOutputs')}
              description={t('settings.captureAllAudioOutputsDescription')}
            >
              <Switch
                checked={settings.captureAllAudioOutputs}
                onCheckedChange={handleCaptureAllAudioOutputsChange}
              />
            </Group>
          )}
        </SettingsSection>
        <TrustedLinksSettings
          servers={servers}
          allowedLinkSchemes={allowedLinkSchemes}
        />
        <TunnelSettings
          servers={servers}
          tunnelAllowedIds={tunnelAllowedIds}
          tunnels={tunnels}
        />
        <SharedServiceSettings
          servers={servers}
          sharedServicesAllowedIds={sharedServicesAllowedIds}
          sharedServices={sharedServices}
        />
        <FolderSettings
          title={t('settings.appFolder')}
          description={t('settings.appFolderDescription')}
          openLabel={t('settings.openAppFolder')}
          getFolder={handleGetAppFolder}
          onOpen={handleOpenAppFolder}
        />
        <SettingsSection title={t('settings.diagnostics')}>
          <Group
            label={t('settings.diagnosticLogLevel')}
            description={t('settings.diagnosticLogLevelDescription')}
          >
            <select
              aria-label={t('settings.diagnosticLogLevel')}
              className="bg-background text-foreground rounded border px-3 py-2"
              value={settings.diagnosticLogLevel ?? 'info'}
              onChange={handleDiagnosticLevel}
            >
              {diagnosticLevels.map((level) => (
                <option key={level} value={level}>
                  {level.toUpperCase()}
                </option>
              ))}
            </select>
          </Group>
          <Group
            label={t('settings.diagnosticExport')}
            description={t('settings.diagnosticExportDescription')}
          >
            <Button
              variant="outline"
              className="w-fit"
              disabled={exporting}
              onClick={handleExportDiagnostics}
            >
              {t('settings.diagnosticExport')}
            </Button>
          </Group>
          {!!exportResult && (
            <p role="status" className="text-sm text-muted-foreground">
              {exportResult === 'saved'
                ? t('settings.diagnosticExportSaved')
                : t('settings.diagnosticExportFailed')}
            </p>
          )}
        </SettingsSection>
        <FolderSettings
          title={t('settings.logsFolder')}
          description={t('settings.logsFolderDescription')}
          openLabel={t('settings.openLogsFolder')}
          getFolder={handleGetLogsFolder}
          onOpen={handleOpenLogsFolder}
        />
      </>
    );
  }
);

export { GeneralSettings };
