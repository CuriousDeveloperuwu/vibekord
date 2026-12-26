type TThemePreset = {
  id: string;
  name: string;
  mode: 'dark' | 'light';
};

// The colors live in packages/ui/src/themes.css under the same ids.
export const THEME_PRESETS = [
  { id: 'vibekord', name: 'Vibekord', mode: 'dark' },
  { id: 'midnight', name: 'Midnight', mode: 'dark' },
  { id: 'ocean', name: 'Ocean', mode: 'dark' },
  { id: 'violet', name: 'Violet', mode: 'dark' },
  { id: 'forest', name: 'Forest', mode: 'dark' },
  { id: 'ember', name: 'Ember', mode: 'dark' },
  { id: 'rose', name: 'Rose', mode: 'dark' },
  { id: 'daylight', name: 'Daylight', mode: 'light' }
] as const satisfies readonly TThemePreset[];

export type TThemePresetId = (typeof THEME_PRESETS)[number]['id'];

export const DEFAULT_THEME_PRESET: TThemePresetId = 'vibekord';

export const getThemePreset = (id: string | null | undefined) =>
  THEME_PRESETS.find((preset) => preset.id === id) ?? THEME_PRESETS[0];
