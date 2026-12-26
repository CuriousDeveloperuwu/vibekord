import { onStorageChange } from '@/helpers/on-storage-change';
import {
  getLocalStorageItem,
  LocalStorageKey,
  setLocalStorageItem
} from '@/helpers/storage';
import { getThemePreset, type TThemePresetId } from '@sharkord/shared';
import { applyThemePreset } from '@sharkord/ui';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react';
import { ThemeProviderContext } from './context';

type TThemeProviderProps = {
  children: ReactNode;
};

const loadPreset = () =>
  getThemePreset(getLocalStorageItem(LocalStorageKey.THEME)).id;

const ThemeProvider = memo(({ children }: TThemeProviderProps) => {
  const [preset, setPresetState] = useState<TThemePresetId>(loadPreset);

  useLayoutEffect(() => {
    applyThemePreset(document.documentElement, preset);
  }, [preset]);

  useEffect(
    () =>
      onStorageChange([LocalStorageKey.THEME], () =>
        setPresetState(loadPreset())
      ),
    []
  );

  const setPreset = useCallback((next: TThemePresetId) => {
    setLocalStorageItem(LocalStorageKey.THEME, next);
    setPresetState(next);
  }, []);

  const value = useMemo(
    () => ({ preset, setPreset, resolvedTheme: getThemePreset(preset).mode }),
    [preset, setPreset]
  );

  return (
    <ThemeProviderContext.Provider value={value}>
      {children}
    </ThemeProviderContext.Provider>
  );
});

export { ThemeProvider };
