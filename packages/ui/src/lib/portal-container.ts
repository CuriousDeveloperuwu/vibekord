import { createContext, useContext } from 'react';

const PortalContainerContext = createContext<HTMLElement | undefined>(
  undefined
);

/**
 * Where menus, dialogs and tooltips are drawn. Needed for everything that is rendered
 * into another window, they would open in the main one otherwise.
 */
export const PortalContainerProvider = PortalContainerContext.Provider;

export const usePortalContainer = () => useContext(PortalContainerContext);
