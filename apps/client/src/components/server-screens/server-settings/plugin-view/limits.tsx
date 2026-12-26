import { useOwnUserRoleIds } from '@/features/server/users/hooks';
import { getTRPCClient } from '@/lib/trpc';
import {
  getTrpcError,
  OWNER_ROLE_ID,
  type TPluginBudget,
  type TPluginInfo,
  type TRateLimit
} from '@sharkord/shared';
import { Button, SettingsSection } from '@sharkord/ui';
import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

type TPluginLimitsProps = {
  plugin: TPluginInfo;
};

const isSameLimit = (a?: TRateLimit, b?: TRateLimit) =>
  a?.maxRequests === b?.maxRequests && a?.windowMs === b?.windowMs;

const PluginLimits = memo(({ plugin }: TPluginLimitsProps) => {
  const { t } = useTranslation('settings');
  const roleIds = useOwnUserRoleIds();
  const [approved, setApproved] = useState(plugin.approvedBudget);
  const [saving, setSaving] = useState(false);

  const { id: pluginId, requestedBudget: requested } = plugin;
  const isOwner = roleIds.includes(OWNER_ROLE_ID);
  const isAllowed =
    !!approved &&
    isSameLimit(approved.actions, requested?.actions) &&
    isSameLimit(approved.messages, requested?.messages);

  const save = useCallback(
    async (budget: TPluginBudget | undefined) => {
      setSaving(true);

      try {
        const trpc = getTRPCClient();

        await trpc.plugins.setBudget.mutate({
          pluginId,
          budget: budget ?? null
        });

        setApproved(budget);
      } catch (error) {
        toast.error(getTrpcError(error, t('pluginLimitsFailed')));
      } finally {
        setSaving(false);
      }
    },
    [pluginId, t]
  );

  const handleAllow = useCallback(() => save(requested), [save, requested]);
  const handleRevoke = useCallback(() => save(undefined), [save]);

  if (!requested) return null;

  let status = t('pluginLimitsPending');

  if (approved) status = t('pluginLimitsChanged');
  if (isAllowed) status = t('pluginLimitsAllowed');

  return (
    <SettingsSection
      title={t('pluginLimitsTitle')}
      description={t('pluginLimitsDesc')}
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
      <ul className="space-y-1 text-sm">
        {requested.actions && (
          <li>
            {t('pluginLimitActions', {
              count: requested.actions.maxRequests,
              seconds: requested.actions.windowMs / 1_000
            })}
          </li>
        )}
        {requested.messages && (
          <li>
            {t('pluginLimitMessages', {
              count: requested.messages.maxRequests,
              seconds: requested.messages.windowMs / 1_000
            })}
          </li>
        )}
      </ul>
      <p className="text-xs text-muted-foreground">{status}</p>
    </SettingsSection>
  );
});

PluginLimits.displayName = 'PluginLimits';

export { PluginLimits };
