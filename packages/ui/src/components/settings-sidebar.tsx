import { TestId } from '@sharkord/shared';
import { AlertCircle, type LucideIcon } from 'lucide-react';
import { Fragment, memo, useCallback, type ReactNode } from 'react';
import { cn } from '../lib/utils';
import { AlertDot } from './alert-dot';
import { Separator } from './separator';
import { Tooltip } from './tooltip';

type TSettingsEntry = {
  id: string;
  label: string;
  icon: LucideIcon;
  content: ReactNode;
  logo?: string;
  error?: string;
  alert?: string;
  // entries with the same group follow each other under one heading
  group?: string;
};

type TSidebarEntryProps = {
  entry: TSettingsEntry;
  isSelected: boolean;
  onSelect: (id: string) => void;
};

const SidebarEntry = memo(
  ({ entry, isSelected, onSelect }: TSidebarEntryProps) => {
    const { icon: Icon, logo, label, error, alert } = entry;

    const handleClick = useCallback(
      () => onSelect(entry.id),
      [onSelect, entry.id]
    );

    return (
      <button
        data-testid={TestId.SETTINGS_SIDEBAR_ENTRY}
        aria-current={isSelected ? 'page' : undefined}
        onClick={handleClick}
        className={cn(
          'flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors pointer-coarse:py-3 hover:bg-accent',
          isSelected && 'bg-accent font-medium'
        )}
      >
        {logo ? (
          <img
            src={logo}
            alt=""
            className="h-4 w-4 shrink-0 rounded-sm object-cover"
          />
        ) : (
          <Icon className="h-4 w-4 shrink-0" />
        )}
        <span className="truncate">{label}</span>
        {error && (
          <Tooltip content={error}>
            <AlertCircle
              role="img"
              aria-label={error}
              className="ml-auto h-4 w-4 shrink-0 text-destructive"
            />
          </Tooltip>
        )}
        {!error && alert && <AlertDot label={alert} className="ml-auto" />}
      </button>
    );
  }
);

type TSettingsSidebarProps = {
  entries: TSettingsEntry[];
  pluginEntries: TSettingsEntry[];
  selectedId: string;
  onSelect: (id: string) => void;
  className?: string;
};

const SettingsSidebar = memo(
  ({
    entries,
    pluginEntries,
    selectedId,
    onSelect,
    className
  }: TSettingsSidebarProps) => {
    return (
      <nav
        className={cn(
          'w-60 shrink-0 space-y-1 overflow-y-auto border-r bg-background p-3',
          className
        )}
      >
        {entries.map((entry, index) => (
          <Fragment key={entry.id}>
            {entry.group && entry.group !== entries[index - 1]?.group && (
              <h2 className="truncate px-3 pt-4 pb-1 text-xs font-semibold text-muted-foreground first:pt-1">
                {entry.group}
              </h2>
            )}
            <SidebarEntry
              entry={entry}
              isSelected={entry.id === selectedId}
              onSelect={onSelect}
            />
          </Fragment>
        ))}

        {pluginEntries.length > 0 && (
          <>
            <Separator className="my-3" />
            {pluginEntries.map((entry) => (
              <SidebarEntry
                key={entry.id}
                entry={entry}
                isSelected={entry.id === selectedId}
                onSelect={onSelect}
              />
            ))}
          </>
        )}
      </nav>
    );
  }
);

export { SettingsSidebar };
export type { TSettingsEntry };
