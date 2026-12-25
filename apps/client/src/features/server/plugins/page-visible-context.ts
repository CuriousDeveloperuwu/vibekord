import { createContext, useContext } from 'react';

const PluginPageVisibleContext = createContext(true);

const usePluginPageVisible = () => useContext(PluginPageVisibleContext);

export { PluginPageVisibleContext, usePluginPageVisible };
