import { ChevronLeft } from 'lucide-react';
import { memo, useCallback, useState, type ReactNode } from 'react';
import { useBackGuard } from '../lib/use-back-guard';
import { MEDIA_QUERY, useMediaQuery } from '../lib/use-media-query';
import { cn } from '../lib/utils';
import { Button } from './button';
import { SettingsSidebar, type TSettingsEntry } from './settings-sidebar';

type TSettingsLayoutProps = {
  title: string;
  entries: TSettingsEntry[];
  pluginEntries?: TSettingsEntry[];
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  headerAction?: ReactNode;
  fillContent?: boolean;
  // keeps the content mounted while entries with the same key are selected
  contentKey?: string;
  // opens the selected entry instead of the list on a phone
  startOnEntry?: boolean;
};

const NO_ENTRIES: TSettingsEntry[] = [];

const SettingsLayout = memo(
  ({
    title,
    entries,
    pluginEntries = NO_ENTRIES,
    selectedId,
    onSelect,
    onClose,
    children,
    footer,
    headerAction,
    fillContent,
    contentKey,
    startOnEntry
  }: TSettingsLayoutProps) => {
    const isDesktop = useMediaQuery(MEDIA_QUERY.md);
    // a phone shows either the list or the selected entry
    const [isListOpen, setIsListOpen] = useState(!startOnEntry);
    const [previousId, setPreviousId] = useState(selectedId);
    const isEntryOnly = !isDesktop && !isListOpen;

    if (selectedId !== previousId) {
      setPreviousId(selectedId);
      setIsListOpen(false);
    }

    const handleSelect = useCallback(
      (id: string) => {
        setIsListOpen(false);
        onSelect(id);
      },
      [onSelect]
    );

    const handleBack = useCallback(() => {
      if (isEntryOnly) setIsListOpen(true);
      else onClose();
    }, [isEntryOnly, onClose]);

    useBackGuard(!isDesktop, handleBack);

    const selectedLabel = [...entries, ...pluginEntries].find(
      ({ id }) => id === selectedId
    )?.label;

    return (
      <div className="flex h-[var(--app-height,100dvh)] flex-col bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] text-foreground">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4 max-md:h-12 max-md:px-2">
          <Button variant="ghost" size="icon" onClick={handleBack}>
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <h1 className="flex-1 truncate text-lg font-semibold">
            {isEntryOnly ? (selectedLabel ?? title) : title}
          </h1>
          {headerAction}
        </div>

        <div className="relative flex min-h-0 flex-1">
          <SettingsSidebar
            entries={entries}
            pluginEntries={pluginEntries}
            selectedId={selectedId}
            onSelect={handleSelect}
            className={cn(
              !isDesktop &&
                'w-full border-r-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]',
              isEntryOnly && 'hidden'
            )}
          />

          <main
            key={contentKey ?? selectedId}
            className={cn(
              'min-w-0 flex-1',
              !isDesktop && isListOpen && 'hidden',
              fillContent ? 'flex flex-col' : 'overflow-y-auto'
            )}
          >
            {fillContent ? (
              children
            ) : (
              <div className="mx-auto max-w-4xl space-y-6 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:p-6 md:pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
                {children}
              </div>
            )}

            {footer}
          </main>
        </div>
      </div>
    );
  }
);

export { SettingsLayout };
