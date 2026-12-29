import { logDebug } from '@/helpers/browser-logger';
import { Lock } from 'lucide-react';
import { memo, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { createGaragePlayer, type TGaragePlayer } from './player';

type TGarageProps = {
  guests: number;
  // without the server in the corner
  isDirect: boolean;
  pingMs?: number;
};

const Garage = memo(({ guests, isDirect, pingMs }: TGarageProps) => {
  const { t } = useTranslation('sidebar');
  const stageRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<TGaragePlayer>(undefined);

  useEffect(() => {
    // not in the markup, a canvas whose context was given up cannot be used again
    const canvas = document.createElement('canvas');

    canvas.className = 'absolute inset-0 h-full w-full';
    stageRef.current?.append(canvas);

    let player: TGaragePlayer | undefined;

    try {
      player = createGaragePlayer(canvas);
    } catch (error) {
      // only a picture, the connection works without it
      logDebug('failed to draw the garage', error);
    }

    playerRef.current = player;

    return () => {
      player?.close();
      canvas.remove();
    };
  }, []);

  useEffect(() => {
    playerRef.current?.show(guests, isDirect);
  }, [guests, isDirect]);

  let note = t('serviceEncrypted');

  if (guests === 0) {
    note = t('waitingForPlayers');
  } else if (pingMs !== undefined) {
    note = t('serviceEncryptedPing', { ping: pingMs });
  }

  return (
    <div className="relative aspect-video">
      <div ref={stageRef} aria-hidden="true" className="absolute inset-0" />
      <span className="absolute bottom-2.5 left-4 flex items-center gap-2 text-xs text-muted-foreground">
        <Lock className="h-3.5 w-3.5" />
        {note}
      </span>
    </div>
  );
});

export { Garage };
