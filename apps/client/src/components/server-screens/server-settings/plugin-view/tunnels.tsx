import { useOwnUserRoleIds } from '@/features/server/users/hooks';
import { getTRPCClient } from '@/lib/trpc';
import {
  getTrpcError,
  OWNER_ROLE_ID,
  type TPluginInfo
} from '@sharkord/shared';
import { Button, SettingsSection } from '@sharkord/ui';
import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

type TPluginTunnelsProps = {
  plugin: TPluginInfo;
};

const PluginTunnels = memo(({ plugin }: TPluginTunnelsProps) => {
  const { t } = useTranslation('settings');
  const roleIds = useOwnUserRoleIds();
  const [approved, setApproved] = useState(plugin.approvedTunnels);
  const [saving, setSaving] = useState(false);

  const { id: pluginId, requestedTunnels: requested } = plugin;
  const isOwner = roleIds.includes(OWNER_ROLE_ID);
  const isAllowed =
    !!requested?.every((target) => approved?.includes(target)) &&
    approved?.length === requested.length;

  const save = useCallback(
    async (targets: string[] | undefined) => {
      setSaving(true);

      try {
        const trpc = getTRPCClient();

        await trpc.plugins.setTunnelTargets.mutate({
          pluginId,
          targets: targets ?? null
        });

        setApproved(targets);
      } catch (error) {
        toast.error(getTrpcError(error, t('pluginTunnelsFailed')));
      } finally {
        setSaving(false);
      }
    },
    [pluginId, t]
  );

  const handleAllow = useCallback(() => save(requested), [save, requested]);
  const handleRevoke = useCallback(() => save(undefined), [save]);

  if (!requested) return null;

  let status = t('pluginTunnelsPending');

  if (approved) status = t('pluginTunnelsChanged');
  if (isAllowed) status = t('pluginLimitsAllowed');

  return (
    <SettingsSection
      title={t('pluginTunnelsTitle')}
      description={t('pluginTunnelsDesc')}
      action={
        isOwner && (
          <>
            {approved && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleRevoke}
                disabled={saving}
              >
                {t('pluginLimitsRevoke')}
              </Button>
            )}
            {!isAllowed && (
              <Button size="sm" onClick={handleAllow} disabled={saving}>
                {t('pluginLimitsAllow')}
              </Button>
            )}
          </>
        )
      }
    >
      <ul className="space-y-1 font-mono text-sm">
        {requested.map((target) => (
          <li key={target}>{target}</li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">{status}</p>
    </SettingsSection>
  );
});

PluginTunnels.displayName = 'PluginTunnels';

export { PluginTunnels };
