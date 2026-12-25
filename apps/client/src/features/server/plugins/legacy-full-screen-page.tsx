import type { TPluginPage } from '@sharkord/shared';
import type { ComponentType } from 'react';

const LEGACY_SLOT = 'full_screen';

// SDK v2 plugins could put components in a full screen slot, which pages replaced
const getLegacyFullScreenPage = (
  mod: { components?: Record<string, unknown> } | undefined,
  label: string
): TPluginPage | undefined => {
  const slot = mod?.components?.[LEGACY_SLOT];

  if (!Array.isArray(slot) || slot.length === 0) return undefined;

  const components = slot as ComponentType[];

  const LegacyFullScreen = () => (
    <>
      {components.map((Component, index) => (
        <Component key={index} />
      ))}
    </>
  );

  return { id: LEGACY_SLOT, label, component: LegacyFullScreen };
};

export { getLegacyFullScreenPage };
