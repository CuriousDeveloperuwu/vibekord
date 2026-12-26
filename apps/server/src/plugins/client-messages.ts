import type { TPluginClientMessage } from '@sharkord/plugin-sdk';
import { getErrorMessage, type TPluginAccessPolicy } from '@sharkord/shared';
import type { PluginLogger } from './plugin-logger';

type TClientMessageHandler = {
  policy: TPluginAccessPolicy;
  handle: (message: TPluginClientMessage) => void | Promise<void>;
};

class PluginClientMessages {
  private readonly handlers = new Map<string, TClientMessageHandler>();

  constructor(private readonly logger: PluginLogger) {}

  public register = (pluginId: string, handler: TClientMessageHandler) => {
    if (this.handlers.has(pluginId)) {
      throw new Error('clients.onMessage already has a handler.');
    }

    if (typeof handler.handle !== 'function') {
      throw new Error('clients.onMessage needs a function.');
    }

    this.handlers.set(pluginId, handler);

    return () => {
      if (this.handlers.get(pluginId) === handler) {
        this.handlers.delete(pluginId);
      }
    };
  };

  public get = (pluginId: string) => this.handlers.get(pluginId);

  // nobody waits for the outcome, so a failure belongs in the log of the plugin
  public deliver = async (pluginId: string, message: TPluginClientMessage) => {
    try {
      await this.handlers.get(pluginId)?.handle(message);
    } catch (error) {
      this.logger.log(
        pluginId,
        'error',
        `clients.onMessage failed: ${getErrorMessage(error)}`
      );
    }
  };

  public unload = (pluginId: string) => {
    this.handlers.delete(pluginId);
  };
}

export { PluginClientMessages };
export type { TClientMessageHandler };
