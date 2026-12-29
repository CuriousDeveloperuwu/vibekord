import { applyThemePreset } from '@sharkord/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { detectLanguage } from '../../shared/detect-language';
import { i18n, i18nReady } from '../i18n';
import '../index.css';
import { ShareService } from './share-service';

await i18nReady;

const { serverName, users, language, theme } =
  await window.shareService.getState();

await i18n.changeLanguage(language ?? detectLanguage(navigator.languages));
applyThemePreset(document.documentElement, theme);
document.title = i18n.t('shareService.title');

const container = document.getElementById('root');

if (!container) {
  throw new Error('Root element not found');
}

const root = createRoot(container);

root.render(
  <StrictMode>
    <ShareService serverName={serverName} users={users} />
  </StrictMode>
);
