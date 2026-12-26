import { appSliceActions, loadPreferences } from './app/slice';
import { loadVoicePreferences, serverSliceActions } from './server/slice';
import { store } from './store';

// Keeps the store in step with settings changed in another tab or on another server.
const syncPreferences = () => {
  window.addEventListener('storage', () => {
    store.dispatch(appSliceActions.setPreferences(loadPreferences()));
    store.dispatch(
      serverSliceActions.setVoicePreferences(loadVoicePreferences())
    );
  });
};

export { syncPreferences };
