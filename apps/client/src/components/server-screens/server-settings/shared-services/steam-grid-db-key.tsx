import { getTRPCClient } from '@/lib/trpc';
import { getTrpcError, zSteamGridDbKey } from '@sharkord/shared';
import { Button, Group, Input } from '@sharkord/ui';
import { memo, useCallback, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

const KEY_URL = 'https://www.steamgriddb.com/profile/preferences/api';

type TSteamGridDbKeyProps = {
  hasStoredKey: boolean;
};

const SteamGridDbKey = memo(({ hasStoredKey }: TSteamGridDbKeyProps) => {
  const { t } = useTranslation('settings');
  const [hasKey, setHasKey] = useState(hasStoredKey);
  const [draft, setDraft] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const { success: isValid } = zSteamGridDbKey.min(1).safeParse(draft);

  const save = useCallback(
    async (key: string) => {
      setIsSaving(true);

      try {
        const trpc = getTRPCClient();

        await trpc.sharedServices.updateSteamGridDbKey.mutate({ key });
        setHasKey(key !== '');
        setDraft('');
        toast.success(
          key ? t('steamGridDbKeySaved') : t('steamGridDbKeyRemoved')
        );
      } catch (error) {
        toast.error(getTrpcError(error, t('failedUpdateSettings')));
      } finally {
        setIsSaving(false);
      }
    },
    [t]
  );

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => setDraft(event.target.value),
    []
  );
  const handleSave = useCallback(() => save(draft.trim()), [save, draft]);
  const handleRemove = useCallback(() => save(''), [save]);

  return (
    <Group
      label={t('steamGridDbKeyLabel')}
      description={t('steamGridDbKeyDesc')}
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 max-w-sm flex-1">
          <Input
            type="password"
            autoComplete="off"
            aria-label={t('steamGridDbKeyLabel')}
            placeholder={
              hasKey
                ? t('steamGridDbKeyStored')
                : t('steamGridDbKeyPlaceholder')
            }
            value={draft}
            onChange={handleChange}
          />
        </div>
        <Button
          variant="outline"
          onClick={handleSave}
          disabled={!isValid || isSaving}
        >
          {t('steamGridDbKeySave')}
        </Button>
        {hasKey && (
          <Button variant="ghost" onClick={handleRemove} disabled={isSaving}>
            {t('steamGridDbKeyRemove')}
          </Button>
        )}
      </div>
      <a
        href={KEY_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="w-fit text-sm underline underline-offset-4"
      >
        {t('steamGridDbKeyCreate')}
      </a>
    </Group>
  );
});

export { SteamGridDbKey };
