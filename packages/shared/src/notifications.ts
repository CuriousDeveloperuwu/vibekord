export type TMessageNotificationTarget = {
  type: 'message';
  channelId: number;
  messageId: number;
  parentMessageId?: number;
  isDm: boolean;
};

export type TPluginNotificationTarget = {
  type: 'plugin';
  pluginId: string;
  data?: unknown;
};

export type TSharedServicesNotificationTarget = { type: 'shared-services' };

export type TNotificationTarget =
  | TMessageNotificationTarget
  | TPluginNotificationTarget
  | TSharedServicesNotificationTarget;

export type TAppNotification = {
  title: string;
  body: string;
  icon?: string;
  target?: TNotificationTarget;
};

export type TPluginNotification = {
  title: string;
  body: string;
  icon?: string;
  data?: unknown;
};

export const PLUGIN_NOTIFICATION_DATA_MAX_LENGTH = 4096; // 4 KB max length for plugin notification data
