import { cn } from '@sharkord/ui';
import type { LucideIcon } from 'lucide-react';
import { memo } from 'react';

type TRouteButtonProps = {
  icon: LucideIcon;
  title: string;
  description: string;
  isActive: boolean;
  isDisabled: boolean;
  onClick: () => void;
};

const RouteButton = memo(
  ({
    icon: Icon,
    title,
    description,
    isActive,
    isDisabled,
    onClick
  }: TRouteButtonProps) => (
    <button
      type="button"
      aria-pressed={isActive}
      disabled={isDisabled}
      onClick={onClick}
      className={cn(
        'flex flex-[1_1_13rem] items-center gap-3 rounded-lg px-4 py-2.5 text-left disabled:opacity-60',
        isActive
          ? 'bg-primary text-primary-foreground'
          : 'text-muted-foreground enabled:hover:bg-muted'
      )}
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs">{description}</span>
      </span>
    </button>
  )
);

export { RouteButton };
