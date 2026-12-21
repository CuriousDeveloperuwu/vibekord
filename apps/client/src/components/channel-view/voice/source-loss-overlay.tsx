import type { TSourceLossState } from '@sharkord/shared';
import { Button } from '@sharkord/ui';
import { memo, useCallback, useEffect, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';

type TProps = {
  state: TSourceLossState;
  act: (action: 'wait' | 'stop') => void;
};

const stopPropagation = (event: MouseEvent) => event.stopPropagation();

export const SourceLossOverlay = memo(({ state, act }: TProps) => {
  const { t } = useTranslation('common');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [state.deadline]);
  const handleWait = useCallback(() => act('wait'), [act]);
  const handleStop = useCallback(() => act('stop'), [act]);
  const seconds = Math.max(0, Math.ceil((state.deadline - now) / 1000));
  return (
    <div
      data-voice-overlay
      className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/85 p-4 text-center text-white"
      onMouseDown={stopPropagation}
      onDoubleClick={stopPropagation}
    >
      <p role="status" className="font-medium">
        {t(state.leagueWaiting ? 'sourceLossLeague' : 'sourceLossTitle')}
      </p>
      {state.requiresReselect && (
        <p className="text-xs">{t('sourceLossPortal')}</p>
      )}
      <p className="text-3xl font-semibold tabular-nums">{seconds}s</p>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={state.leagueWaiting || seconds === 0}
          onClick={handleWait}
        >
          {t('sourceLossWait')}
        </Button>
        <Button size="sm" variant="destructive" onClick={handleStop}>
          {t('sourceLossStop')}
        </Button>
      </div>
    </div>
  );
});
