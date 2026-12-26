import { DEFAULT_THEME_PRESET, type TThemePresetId } from '@sharkord/shared';
import { createContext } from 'react';

export type TThemeProviderState = {
  resolvedTheme: 'light' | 'dark';
  preset: TThemePresetId;
  setPreset: (preset: TThemePresetId) => void;
};

const initialState: TThemeProviderState = {
  resolvedTheme: 'dark',
  preset: DEFAULT_THEME_PRESET,
  setPreset: () => null
};

export const ThemeProviderContext =
  createContext<TThemeProviderState>(initialState);
