import { Button, cn } from '@sharkord/ui';
import { RefreshCw } from 'lucide-react';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { TServiceCandidate } from '../../shared/types';

type TCandidateProps = {
  candidate: TServiceCandidate;
  isSelected: boolean;
  onSelect: (candidate: TServiceCandidate) => void;
};

const Candidate = memo(
  ({ candidate, isSelected, onSelect }: TCandidateProps) => {
    const { name, process, isKnown, ports } = candidate;

    const handleClick = useCallback(
      () => onSelect(candidate),
      [onSelect, candidate]
    );

    const summary = ports
      .map(({ protocol, port }) => `${protocol.toUpperCase()} ${port}`)
      .join(', ');

    return (
      <button
        type="button"
        aria-pressed={isSelected}
        onClick={handleClick}
        className={cn(
          'flex w-full flex-col rounded-md border border-border px-3 py-2 text-left hover:bg-accent',
          isSelected && 'bg-accent ring-2 ring-primary'
        )}
      >
        <span className="truncate text-sm font-medium">
          {isKnown && process ? `${name} (${process})` : name}
        </span>
        <span className="truncate text-xs text-muted-foreground">
          {summary}
        </span>
      </button>
    );
  }
);

type TCandidatesProps = {
  candidates: TServiceCandidate[] | undefined;
  selected: TServiceCandidate | undefined;
  onSelect: (candidate: TServiceCandidate) => void;
  onRefresh: () => void;
};

const Candidates = memo(
  ({ candidates, selected, onSelect, onRefresh }: TCandidatesProps) => {
    const { t } = useTranslation();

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
        {candidates?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t('shareService.nothingFound')}
          </p>
        )}
        <div className="max-h-48 space-y-2 overflow-y-auto p-0.5">
          {candidates?.map((candidate) => (
            <Candidate
              key={`${candidate.process} ${candidate.ports[0]?.protocol} ${candidate.ports[0]?.port}`}
              candidate={candidate}
              isSelected={candidate === selected}
              onSelect={onSelect}
            />
          ))}
        </div>
      </section>
    );
  }
);

export { Candidates };
