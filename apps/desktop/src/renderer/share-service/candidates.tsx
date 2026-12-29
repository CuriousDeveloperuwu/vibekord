import { Button } from '@sharkord/ui';
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import { memo, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TServiceCandidate } from '../../shared/types';
import { formatGamePort, formatPorts, ServiceRow } from './service-row';

type TCandidateProps = {
  candidate: TServiceCandidate;
  onSelect: (candidate: TServiceCandidate) => void;
};

const Candidate = memo(({ candidate, onSelect }: TCandidateProps) => {
  const { t } = useTranslation();
  const { name, game, process, ports } = candidate;

  const handleClick = useCallback(
    () => onSelect(candidate),
    [onSelect, candidate]
  );

  const program = game ? process : t('shareService.notRecognized');
  // only a known game tells which of its ports is the one to join
  const shownPorts = ports[0]?.isSuggested
    ? t('shareService.gamePortIs', { port: formatGamePort(ports) })
    : formatPorts(ports);
  const details = [program, shownPorts].filter(Boolean).join(', ');

  return (
    <ServiceRow name={name} game={game} details={[details]}>
      <Button
        variant="outline"
        size="sm"
        aria-label={t('shareService.setUpService', { name })}
        onClick={handleClick}
      >
        {t('shareService.setUp')}
      </Button>
    </ServiceRow>
  );
});

type TCandidatesProps = {
  candidates: TServiceCandidate[] | undefined;
  onSelect: (candidate: TServiceCandidate) => void;
  onRefresh: () => void;
};

const Candidates = memo(
  ({ candidates, onSelect, onRefresh }: TCandidatesProps) => {
    const { t } = useTranslation();
    const [isShowingOthers, setIsShowingOthers] = useState(false);

    const handleToggleOthers = useCallback(
      () => setIsShowingOthers((isShowing) => !isShowing),
      []
    );

    const games = candidates?.filter(({ game }) => game);
    const others = candidates?.filter(({ game }) => !game) ?? [];
    const ToggleIcon = isShowingOthers ? ChevronDown : ChevronRight;

    const renderCandidate = (candidate: TServiceCandidate) => (
      <Candidate
        key={`${candidate.process} ${formatPorts(candidate.ports)}`}
        candidate={candidate}
        onSelect={onSelect}
      />
    );

    return (
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-sm font-medium">{t('shareService.running')}</h2>
          <Button
            variant="ghost"
            size="sm"
            onClick={onRefresh}
            disabled={!candidates}
          >
            <RefreshCw className="h-4 w-4" />
            {t('shareService.refresh')}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          {t('shareService.onlyYou')}
        </p>
        {games?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t('shareService.nothingFound')}
          </p>
        )}
        <ul className="space-y-2">{games?.map(renderCandidate)}</ul>
        {others.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={isShowingOthers}
            onClick={handleToggleOthers}
          >
            <ToggleIcon className="h-4 w-4" />
            {t('shareService.otherPrograms')}
          </Button>
        )}
        {isShowingOthers && (
          <ul className="space-y-2">{others.map(renderCandidate)}</ul>
        )}
      </section>
    );
  }
);

export { Candidates };
