import {
  MEDIA_EXTRAS_PREFERENCE,
  parseMediaExtras,
  type TMediaExtras
} from '@sharkord/shared';
import { useCallback, useMemo } from 'react';
import type { TDesktopSettings } from '../../shared/types';

const savePreference = (key: string, value: string) => {
  window.desktop.updateClientPreferences({ [key]: value }).catch(console.error);
};

const useMediaExtras = (settings: TDesktopSettings) => {
  const stored = settings.clientPreferences?.[MEDIA_EXTRAS_PREFERENCE];
  const extras = useMemo(() => parseMediaExtras(stored ?? null), [stored]);

  const update = useCallback(
    (patch: TMediaExtras) =>
      savePreference(
        MEDIA_EXTRAS_PREFERENCE,
        // the parser also gives the stored form its fixed order
        JSON.stringify(
          parseMediaExtras(JSON.stringify({ ...extras, ...patch }))
        )
      ),
    [extras]
  );

  return { extras, update };
};

export { savePreference, useMediaExtras };
