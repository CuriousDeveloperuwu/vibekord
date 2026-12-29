import { createContext, useContext } from 'react';

const PluginPageWindowContext = createContext<Window>(window);

const usePluginPageWindow = () => useContext(PluginPageWindowContext);

export { PluginPageWindowContext, usePluginPageWindow };
