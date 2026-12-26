import { getThemePreset } from '@sharkord/shared';

// `dark` switches the dark variants of shared components, the attribute the colors
const applyThemePreset = (root: HTMLElement, id: string | null | undefined) => {
  const preset = getThemePreset(id);

  root.dataset.theme = preset.id;
  root.classList.toggle('dark', preset.mode === 'dark');
  root.classList.toggle('light', preset.mode === 'light');

  return preset;
};

export { applyThemePreset };
