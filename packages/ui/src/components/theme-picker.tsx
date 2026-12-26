import { THEME_PRESETS, type TThemePresetId } from '@sharkord/shared';
import { Check } from 'lucide-react';
import { memo, useCallback } from 'react';
import { cn } from '../lib/utils';

type TThemeOptionProps = {
  preset: (typeof THEME_PRESETS)[number];
  isSelected: boolean;
  onSelect: (id: TThemePresetId) => void;
};

const ThemeOption = memo(
  ({ preset, isSelected, onSelect }: TThemeOptionProps) => {
    const handleClick = useCallback(
      () => onSelect(preset.id),
      [onSelect, preset.id]
    );

    return (
      <button
        type="button"
        role="radio"
        aria-checked={isSelected}
        onClick={handleClick}
        className="group flex flex-col gap-2 rounded-lg text-left text-sm outline-none"
      >
        <span
          data-theme={preset.id}
          aria-hidden="true"
          className={cn(
            'flex h-20 w-full overflow-hidden rounded-lg border bg-background transition-shadow group-focus-visible:ring-2 group-focus-visible:ring-ring',
            isSelected && 'ring-2 ring-primary'
          )}
        >
          <span className="flex w-1/3 flex-col gap-1.5 border-r bg-sidebar p-2">
            <span className="h-1.5 w-3/4 rounded-full bg-muted-foreground/60" />
            <span className="h-3 rounded bg-accent" />
            <span className="h-1.5 w-1/2 rounded-full bg-muted-foreground/40" />
          </span>
          <span className="flex flex-1 flex-col justify-end gap-1.5 p-2">
            <span className="h-1.5 w-2/3 rounded-full bg-foreground/80" />
            <span className="h-1.5 w-1/2 rounded-full bg-muted-foreground/60" />
            <span className="mt-1 flex items-center gap-1.5">
              <span className="h-4 flex-1 rounded bg-card ring-1 ring-border" />
              <span className="size-4 rounded bg-primary" />
            </span>
          </span>
        </span>
        <span className="flex items-center gap-1.5">
          {preset.name}
          {isSelected && <Check className="size-4 text-primary" />}
        </span>
      </button>
    );
  }
);

type TThemePickerProps = {
  label: string;
  value: TThemePresetId;
  onChange: (id: TThemePresetId) => void;
};

const ThemePicker = memo(({ label, value, onChange }: TThemePickerProps) => (
  <div
    role="radiogroup"
    aria-label={label}
    className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4"
  >
    {THEME_PRESETS.map((preset) => (
      <ThemeOption
        key={preset.id}
        preset={preset}
        isSelected={preset.id === value}
        onSelect={onChange}
      />
    ))}
  </div>
));

export { ThemePicker };
