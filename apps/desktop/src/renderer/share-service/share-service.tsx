import { Button } from '@sharkord/ui';
import { memo, useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  TSavedService,
  TServiceCandidate,
  TShareRequest,
  TShareServiceState
} from '../../shared/types';
import { Candidates } from './candidates';
import {
  EMPTY_DRAFT,
  getCandidateDraft,
  getSavedDraft,
  type TDraft
} from './draft';
import { SavedServices } from './saved-services';
import { ServiceForm } from './service-form';

const detect = () =>
  window.shareService.detect().catch((): TServiceCandidate[] => []);

type TShareServiceProps = Pick<
  TShareServiceState,
  'serverName' | 'users' | 'saved' | 'sharedPorts'
>;

const ShareService = memo(
  ({ serverName, users, saved, sharedPorts }: TShareServiceProps) => {
    const { t } = useTranslation();
    const [savedServices, setSavedServices] = useState(saved);
    const [candidates, setCandidates] = useState<TServiceCandidate[]>();
    const [draft, setDraft] = useState<TDraft>();
    const [isSharing, setIsSharing] = useState(false);
    const [error, setError] = useState<string>();

    useEffect(() => {
      detect().then(setCandidates);
    }, []);

    const openDraft = useCallback((next?: TDraft) => {
      setError(undefined);
      setDraft(next);
    }, []);

    const handleRefresh = useCallback(async () => {
      setCandidates(undefined);
      setCandidates(await detect());
    }, []);

    const handleSelect = useCallback(
      (candidate: TServiceCandidate) => openDraft(getCandidateDraft(candidate)),
      [openDraft]
    );

    const handleEdit = useCallback(
      (service: TSavedService, candidate?: TServiceCandidate) => {
        const userIds = users.map(({ id }) => id);

        openDraft(getSavedDraft(service, userIds, candidate));
      },
      [openDraft, users]
    );

    const handleManual = useCallback(() => openDraft(EMPTY_DRAFT), [openDraft]);
    const handleBack = useCallback(() => openDraft(), [openDraft]);

    const handleCancel = useCallback(() => {
      window.shareService.cancel();
    }, []);

    const handleShare = useCallback(
      async (request: TShareRequest) => {
        setIsSharing(true);
        setError(undefined);

        try {
          const failure = await window.shareService.share(request);

          if (failure !== null) setError(failure || t('shareService.failed'));
        } catch {
          setError(t('shareService.failed'));
        } finally {
          setIsSharing(false);
        }
      },
      [t]
    );

    const handleShareSaved = useCallback(
      ({ id, process, isDirectAllowed = false, ...offer }: TSavedService) =>
        handleShare({
          offer,
          savedId: id,
          process,
          isSaved: true,
          isDirectAllowed
        }),
      [handleShare]
    );

    const handleRemove = useCallback(
      async (savedId: string) => {
        try {
          await window.shareService.remove(savedId);
          setSavedServices((services) =>
            services.filter(({ id }) => id !== savedId)
          );
          openDraft();
        } catch {
          setError(t('shareService.failedRemove'));
        }
      },
      [openDraft, t]
    );

    if (draft) {
      return (
        <div className="flex h-screen flex-col bg-background text-foreground">
          <ServiceForm
            draft={draft}
            users={users}
            isSharing={isSharing}
            error={error}
            onBack={handleBack}
            onRemove={handleRemove}
            onShare={handleShare}
          />
        </div>
      );
    }

    return (
      <div className="flex h-screen flex-col bg-background text-foreground">
        <main className="flex-1 space-y-6 overflow-y-auto p-6">
          <h1 className="text-lg font-semibold">
            {t('shareService.heading', { name: serverName })}
          </h1>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <SavedServices
            saved={savedServices}
            users={users}
            candidates={candidates}
            sharedPorts={sharedPorts}
            isSharing={isSharing}
            onEdit={handleEdit}
            onShare={handleShareSaved}
          />
          <Candidates
            candidates={candidates}
            onSelect={handleSelect}
            onRefresh={handleRefresh}
          />
        </main>
        <footer className="flex justify-between gap-2 border-t border-border p-4">
          <Button variant="outline" onClick={handleManual}>
            {t('shareService.enterPort')}
          </Button>
          <Button variant="ghost" onClick={handleCancel}>
            {t('cancel')}
          </Button>
        </footer>
      </div>
    );
  }
);

export { ShareService };
