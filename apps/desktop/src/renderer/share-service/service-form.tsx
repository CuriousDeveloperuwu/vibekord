import {
  SHARED_SERVICE_MAX_NAME_LENGTH,
  zSharedServiceOffer,
  type TDesktopSharedServiceUser
} from '@sharkord/shared';
import { Button, Group, Input, Switch } from '@sharkord/ui';
import { memo, useCallback, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TShareRequest } from '../../shared/types';
import { Access } from './access';
import type { TDraft } from './draft';
import { Ports } from './ports';

type TServiceFormProps = {
  draft: TDraft;
  users: TDesktopSharedServiceUser[];
  isSharing: boolean;
  error: string | undefined;
  onBack: () => void;
  onRemove: (savedId: string) => void;
  onShare: (request: TShareRequest) => void;
};

const ServiceForm = memo(
  ({
    draft,
    users,
    isSharing,
    error,
    onBack,
    onRemove,
    onShare
  }: TServiceFormProps) => {
    const { t } = useTranslation();
    const { savedId, game, process } = draft;
    const [name, setName] = useState(draft.name);
    const [options, setOptions] = useState(draft.options);
    const [allowedUserIds, setAllowedUserIds] = useState(draft.allowedUserIds);
    const [isDirectAllowed, setIsDirectAllowed] = useState(
      draft.isDirectAllowed ?? false
    );
    const [isSaved, setIsSaved] = useState(true);

    const handleNameChange = useCallback(
      (event: ChangeEvent<HTMLInputElement>) => setName(event.target.value),
      []
    );

    const offer = zSharedServiceOffer.safeParse({
      name,
      game,
      ports: options
        .filter(({ isShared }) => isShared)
        .map(({ protocol, port }) => ({ protocol, port })),
      allowedUserIds
    });

    const handleShare = useCallback(() => {
      if (!offer.success) return;

      onShare({
        offer: offer.data,
        savedId,
        process,
        isSaved,
        isDirectAllowed
      });
    }, [offer, onShare, savedId, process, isSaved, isDirectAllowed]);

    const handleRemove = useCallback(() => {
      if (savedId) {
        onRemove(savedId);
      }
    }, [onRemove, savedId]);

    return (
      <>
        <main className="flex-1 space-y-6 overflow-y-auto p-6">
          <h1 className="text-lg font-semibold">
            {draft.name
              ? t('shareService.setUpService', { name: draft.name })
              : t('shareService.enterPort')}
          </h1>
          <Group label={t('shareService.name')}>
            <Input
              aria-label={t('shareService.name')}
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
          <Group
            label={t('shareService.allowDirect')}
            description={
              isDirectAllowed
                ? t('shareService.directDescription')
                : t('shareService.serverDescription')
            }
          >
            <Switch
              aria-label={t('shareService.allowDirect')}
              checked={isDirectAllowed}
              onCheckedChange={setIsDirectAllowed}
            />
          </Group>
          <Group
            label={t('shareService.save')}
            description={t('shareService.saveDescription')}
          >
            <Switch
              aria-label={t('shareService.save')}
              checked={isSaved}
              onCheckedChange={setIsSaved}
            />
          </Group>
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
            {savedId && (
              <Button
                variant="ghost"
                className="mr-auto text-destructive"
                onClick={handleRemove}
              >
                {t('shareService.remove')}
              </Button>
            )}
            <Button variant="ghost" onClick={onBack}>
              {t('shareService.back')}
            </Button>
            <Button
              onClick={handleShare}
              disabled={!offer.success || isSharing}
            >
              {isSaved
                ? t('shareService.saveAndShare')
                : t('shareService.share')}
            </Button>
          </div>
        </footer>
      </>
    );
  }
);

export { ServiceForm };
