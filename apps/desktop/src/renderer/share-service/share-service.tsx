import {
  SHARED_SERVICE_MAX_NAME_LENGTH,
  zSharedServiceOffer,
  type TDesktopSharedServiceUser
} from '@sharkord/shared';
import { Button, Group, Input } from '@sharkord/ui';
import {
  memo,
  useCallback,
  useEffect,
  useState,
  type ChangeEvent
} from 'react';
import { useTranslation } from 'react-i18next';
import type { TServiceCandidate } from '../../shared/types';
import { Access } from './access';
import { Candidates } from './candidates';
import { Ports, type TPortOption } from './ports';

const detect = () =>
  window.shareService.detect().catch((): TServiceCandidate[] => []);

type TShareServiceProps = {
  serverName: string;
  users: TDesktopSharedServiceUser[];
};

const ShareService = memo(({ serverName, users }: TShareServiceProps) => {
  const { t } = useTranslation();
  const [candidates, setCandidates] = useState<TServiceCandidate[]>();
  const [selected, setSelected] = useState<TServiceCandidate>();
  const [name, setName] = useState('');
  const [options, setOptions] = useState<TPortOption[]>([]);
  const [allowedUserIds, setAllowedUserIds] = useState<number[] | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    detect().then(setCandidates);
  }, []);

  const handleRefresh = useCallback(async () => {
    setCandidates(undefined);
    setSelected(undefined);
    setCandidates(await detect());
  }, []);

  const handleSelect = useCallback((candidate: TServiceCandidate) => {
    setSelected(candidate);
    setName(candidate.name);
    setOptions(
      candidate.ports.map(({ protocol, port, isSuggested }) => ({
        protocol,
        port,
        isShared: isSuggested
      }))
    );
  }, []);

  const handleNameChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => setName(event.target.value),
    []
  );

  const handleCancel = useCallback(() => {
    window.shareService.cancel();
  }, []);

  const offer = zSharedServiceOffer.safeParse({
    name,
    ports: options
      .filter(({ isShared }) => isShared)
      .map(({ protocol, port }) => ({ protocol, port })),
    allowedUserIds
  });

  const handleShare = useCallback(async () => {
    if (!offer.success) return;

    setIsSharing(true);
    setError(undefined);

    try {
      const failure = await window.shareService.share(offer.data);

      if (failure !== null) setError(failure || t('shareService.failed'));
    } catch {
      setError(t('shareService.failed'));
    } finally {
      setIsSharing(false);
    }
  }, [offer, t]);

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <main className="flex-1 space-y-6 overflow-y-auto p-6">
        <div className="space-y-1">
          <h1 className="text-lg font-semibold">
            {t('shareService.heading', { name: serverName })}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t('shareService.description')}
          </p>
        </div>
        <Candidates
          candidates={candidates}
          selected={selected}
          onSelect={handleSelect}
          onRefresh={handleRefresh}
        />
        <Group label={t('shareService.name')}>
          <Input
            value={name}
            maxLength={SHARED_SERVICE_MAX_NAME_LENGTH}
            onChange={handleNameChange}
          />
        </Group>
        <Ports options={options} onChange={setOptions} />
        <Access
          users={users}
          allowedUserIds={allowedUserIds}
          onChange={setAllowedUserIds}
        />
      </main>
      <footer className="space-y-3 border-t border-border p-4">
        <p className="text-xs text-muted-foreground">
          {t('shareService.localAddressHint')}
        </p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={handleCancel}>
            {t('cancel')}
          </Button>
          <Button onClick={handleShare} disabled={!offer.success || isSharing}>
            {t('shareService.share')}
          </Button>
        </div>
      </footer>
    </div>
  );
});

export { ShareService };
