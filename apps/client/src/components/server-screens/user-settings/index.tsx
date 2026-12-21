import { PluginSlotRenderer } from '@/components/plugin-slot-renderer';
import { useCan, useUserSettingsPlugins } from '@/features/server/hooks';
import { Permission, PluginSlot } from '@sharkord/shared';
import { MEDIA_QUERY, useMediaQuery, type TSettingsEntry } from '@sharkord/ui';
import {
  Bell,
  Headphones,
  Keyboard,
  KeyRound,
  MonitorSmartphone,
  Package,
  SlidersHorizontal,
  Trash2,
  User
} from 'lucide-react';
import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TServerScreenBaseProps } from '../screens';
import { SettingsShell } from '../settings-shell';
import { DeleteAccount } from './delete-account';
import { Devices } from './devices';
import { Hotkeys } from './hotkeys';
import { Notifications } from './notifications';
import { Others } from './others';
import { Password } from './password';
import { Profile } from './profile';
import { Sessions } from './sessions';

type TUserSettingsProps = TServerScreenBaseProps & {
  switchSettings?: () => void;
  embedded?: boolean;
};

const UserSettings = memo((props: TUserSettingsProps) => {
  const { close, switchSettings, embedded } = props;
  const { t } = useTranslation('settings');
  const can = useCan();
  const userSettingsPlugins = useUserSettingsPlugins();
  const hasFinePointer = useMediaQuery(MEDIA_QUERY.finePointer);

  const entries = useMemo<TSettingsEntry[]>(
    () =>
      [
        {
          id: 'profile',
          label: t('profileTab'),
          icon: User,
          content: <Profile />
        },
        {
          id: 'devices',
          label: t('devicesTab'),
          icon: Headphones,
          content: <Devices />
        },
        {
          id: 'hotkeys',
          label: t('hotkeysTab'),
          icon: Keyboard,
          content: <Hotkeys />
        },
        {
          id: 'password',
          label: t('passwordTab'),
          icon: KeyRound,
          content: <Password />
        },
        {
          id: 'sessions',
          label: t('userSessionsTab'),
          icon: MonitorSmartphone,
          content: <Sessions />
        },
        {
          id: 'notifications',
          label: t('notificationsTab'),
          icon: Bell,
          content: <Notifications />
        },
        {
          id: 'others',
          label: t('othersTab'),
          icon: SlidersHorizontal,
          content: <Others />
        },
        {
          id: 'delete-account',
          label: t('deleteAccountTab'),
          icon: Trash2,
          content: <DeleteAccount />
        }
      ].filter(({ id }) => hasFinePointer || id !== 'hotkeys'),
    [t, hasFinePointer]
  );

  // the plugin owns everything inside its entry, so this renders its slot and
  // nothing else
  const pluginEntries = useMemo<TSettingsEntry[]>(() => {
    if (!can(Permission.USE_PLUGINS)) return [];

    return userSettingsPlugins.map((plugin) => ({
      id: `plugin-${plugin.pluginId}`,
      label: plugin.name,
      icon: Package,
      logo: plugin.logo,
      content: (
        <PluginSlotRenderer
          slotId={PluginSlot.USER_SETTINGS}
          onlyPluginId={plugin.pluginId}
        />
      )
    }));
  }, [can, userSettingsPlugins]);

  return (
    <SettingsShell
      title={t('userSettingsTitle')}
      close={close}
      embedded={embedded}
      switchSettings={switchSettings}
      switchLabel={t('serverSettingsTitle')}
      entries={entries}
      pluginEntries={pluginEntries}
    />
  );
});

export { UserSettings };
