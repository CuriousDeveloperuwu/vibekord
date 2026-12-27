import { getTRPCClient } from '@/lib/trpc';
import { arrayMove } from '@dnd-kit/sortable';
import { getTrpcError, type TPluginInfo } from '@sharkord/shared';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

const usePluginOrder = (
  savedPlugins: TPluginInfo[],
  refetch: () => Promise<void>
) => {
  const { t } = useTranslation('settings');
  // shown while saving, so a dropped plugin does not jump back
  const [pendingIds, setPendingIds] = useState<string[]>();

  const plugins = useMemo(() => {
    if (!pendingIds) return savedPlugins;

    return [...savedPlugins].sort(
      (a, b) => pendingIds.indexOf(a.id) - pendingIds.indexOf(b.id)
    );
  }, [savedPlugins, pendingIds]);

  const save = useCallback(
    async (pluginIds: string[]) => {
      const trpc = getTRPCClient();

      try {
        await trpc.plugins.setOrder.mutate({ pluginIds });
      } catch (error) {
        toast.error(getTrpcError(error, t('pluginOrderFailed')));
      }

      await refetch();
      // a later move has its own order to show
      setPendingIds((current) => (current === pluginIds ? undefined : current));
    },
    [refetch, t]
  );

  const move = useCallback(
    (pluginId: string, targetId: string) => {
      const ids = plugins.map(({ id }) => id);
      const moved = arrayMove(
        ids,
        ids.indexOf(pluginId),
        ids.indexOf(targetId)
      );

      setPendingIds(moved);
      save(moved);
    },
    [plugins, save]
  );

  const reset = useCallback(() => save([]), [save]);

  return { plugins, move, reset };
};

export { usePluginOrder };
