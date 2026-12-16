import { AppWindow, Volume2 } from 'lucide-react';
import { memo, useCallback } from 'react';
import type { TPickableSource } from '../../shared/types';

type TSourceTileProps = {
  source: TPickableSource;
  onPick: (sourceId: string) => void;
};

const SourceTile = memo(({ source, onPick }: TSourceTileProps) => {
  const handleClick = useCallback(() => {
    onPick(source.id);
  }, [onPick, source.id]);

  let preview = <Volume2 className="size-6 text-muted-foreground" />;
  if (source.kind !== 'audio') {
    preview = source.thumbnail ? (
      <img
        src={source.thumbnail}
        alt=""
        className="aspect-video w-full rounded-sm bg-black object-contain"
      />
    ) : (
      <div className="flex aspect-video w-full items-center justify-center rounded-sm bg-muted">
        <AppWindow className="size-8 text-muted-foreground" aria-hidden />
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={handleClick}
      className="flex flex-col gap-2 rounded-md border border-border bg-card p-2 text-left transition-colors hover:border-primary focus-visible:border-primary focus-visible:outline-none"
      title={source.name}
    >
      {preview}
      <span
        className={
          source.kind === 'audio' ? 'break-all text-sm' : 'truncate text-sm'
        }
      >
        {source.name}
      </span>
    </button>
  );
});

export { SourceTile };
