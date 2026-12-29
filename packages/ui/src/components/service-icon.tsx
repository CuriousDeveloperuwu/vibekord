import {
  Anvil,
  Box,
  Car,
  Cog,
  Dices,
  Factory,
  Gamepad2,
  MonitorUp,
  Mountain,
  Pickaxe,
  Skull,
  Sprout,
  Sword,
  TrainFront,
  TreePalm,
  TreePine,
  Wrench,
  type LucideIcon
} from 'lucide-react';
import { memo, useCallback, useState } from 'react';
import { cn } from '../lib/utils';

const GREEN = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
const ORANGE = 'bg-orange-500/15 text-orange-700 dark:text-orange-300';
const BLUE = 'bg-sky-500/15 text-sky-700 dark:text-sky-300';
const PURPLE = 'bg-violet-500/15 text-violet-700 dark:text-violet-300';
const RED = 'bg-red-500/15 text-red-700 dark:text-red-300';
const NEUTRAL = 'bg-muted text-muted-foreground';

type TSymbol = { icon: LucideIcon; className: string };

// drawn by us, the logos of the games belong to their makers
const SYMBOLS = new Map<string, TSymbol>(
  Object.entries({
    Minecraft: { icon: Box, className: GREEN },
    'Minecraft Bedrock': { icon: Box, className: GREEN },
    Luanti: { icon: Box, className: GREEN },
    Terraria: { icon: Pickaxe, className: BLUE },
    Factorio: { icon: Cog, className: ORANGE },
    Satisfactory: { icon: Factory, className: ORANGE },
    Mindustry: { icon: Factory, className: PURPLE },
    "Garry's Mod": { icon: Wrench, className: BLUE },
    'Assetto Corsa': { icon: Car, className: RED },
    'Assetto Corsa Competizione': { icon: Car, className: RED },
    BeamMP: { icon: Car, className: ORANGE },
    FiveM: { icon: Car, className: PURPLE },
    Archipelago: { icon: TreePalm, className: PURPLE },
    Valheim: { icon: Sword, className: BLUE },
    'V Rising': { icon: Sword, className: RED },
    Enshrouded: { icon: Mountain, className: PURPLE },
    'Project Zomboid': { icon: Skull, className: GREEN },
    '7 Days to Die': { icon: Skull, className: RED },
    Rust: { icon: Anvil, className: RED },
    'Stardew Valley': { icon: Sprout, className: GREEN },
    'Vintage Story': { icon: Anvil, className: ORANGE },
    "Don't Starve Together": { icon: TreePine, className: ORANGE },
    'The Forest': { icon: TreePine, className: GREEN },
    'Sons Of The Forest': { icon: TreePine, className: GREEN },
    OpenTTD: { icon: TrainFront, className: BLUE },
    'Foundry Virtual Tabletop': { icon: Dices, className: ORANGE }
  })
);
const OTHER_GAME: TSymbol = { icon: Gamepad2, className: BLUE };
const OTHER_PROGRAM: TSymbol = { icon: MonitorUp, className: NEUTRAL };

export type TServiceIconProps = {
  game?: string;
  /** an image of the game, its symbol is shown without one */
  src?: string;
  className?: string;
};

export const ServiceIcon = memo(
  ({ game, src, className }: TServiceIconProps) => {
    const [failedSrc, setFailedSrc] = useState<string>();

    const handleError = useCallback(() => setFailedSrc(src), [src]);

    const other = game ? OTHER_GAME : OTHER_PROGRAM;
    const symbol = SYMBOLS.get(game ?? '') ?? other;
    const Symbol = symbol.icon;
    const hasImage = !!src && src !== failedSrc;

    return (
      <span
        aria-hidden="true"
        className={cn(
          'grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg',
          hasImage ? NEUTRAL : symbol.className,
          className
        )}
      >
        {hasImage ? (
          <img
            src={src}
            alt=""
            onError={handleError}
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <Symbol className="h-6 w-6" />
        )}
      </span>
    );
  }
);
