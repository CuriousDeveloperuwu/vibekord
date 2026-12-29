import { useIsOwnUserInvisible } from '@/features/server/users/hooks';
import { getTRPCClient } from '@/lib/trpc';
import { useVibekordConnection } from '@/lib/vibekord-connection';
import { getTrpcError, hasVibekordCapability } from '@sharkord/shared';
import { Switch } from '@sharkord/ui';
import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

const InvisibleSwitch = memo(() => {
  const { t } = useTranslation();
  const negotiation = useVibekordConnection();
  const isInvisible = useIsOwnUserInvisible();
  const [isSaving, setIsSaving] = useState(false);

  const handleChange = useCallback(
    async (next: boolean) => {
      setIsSaving(true);

      try {
        const trpc = getTRPCClient();

        await trpc.users.setInvisible.mutate({ isInvisible: next });
      } catch (error) {
        toast.error(getTrpcError(error, t('failedSetInvisible')));
      } finally {
        setIsSaving(false);
      }
    },
    [t]
  );

  if (!hasVibekordCapability(negotiation, 'invisible-v1')) return null;

  return (
    <label className="mt-3 flex cursor-pointer items-center justify-between gap-3">
      <span>
        <span className="block text-sm font-medium">{t('invisible')}</span>
        <span className="block text-xs text-muted-foreground">
          {t('invisibleDescription')}
        </span>
      </span>
      <Switch
        aria-label={t('invisible')}
        checked={isInvisible}
        disabled={isSaving}
        onCheckedChange={handleChange}
      />
    </label>
  );
});

export { InvisibleSwitch };
