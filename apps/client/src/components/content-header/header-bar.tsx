import { IconButton } from '@sharkord/ui';
import { Puzzle } from 'lucide-react';
import { memo, useCallback, useState, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';

type THeaderBarProps = {
  leading?: ReactNode;
  children?: ReactNode;
  pluginActions?: ReactNode;
  actions?: ReactNode;
  trailing?: ReactNode;
  titleRef?: Ref<HTMLDivElement>;
  pluginActionsRef?: Ref<HTMLDivElement>;
  actionsRef?: Ref<HTMLDivElement>;
};

// On a phone the plugins have no room next to the title. They stay mounted and move to a
// row of their own that the puzzle button opens.
const HeaderBar = memo(
  ({
    leading,
    children,
    pluginActions,
    actions,
    trailing,
    titleRef,
    pluginActionsRef,
    actionsRef
  }: THeaderBarProps) => {
    const { t } = useTranslation('topbar');
    const [arePluginsOpen, setArePluginsOpen] = useState(false);

    const togglePlugins = useCallback(
      () => setArePluginsOpen((open) => !open),
      []
    );

    return (
      <div
        data-plugins-open={arePluginsOpen}
        className="group/header flex min-h-12 shrink-0 flex-wrap items-center gap-3 border-b border-border bg-card px-2 pointer-coarse:gap-4 max-md:gap-y-0 md:h-12 md:flex-nowrap md:px-4 phone-landscape:min-h-10"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {leading}
          <div
            ref={titleRef}
            className="flex min-w-0 flex-1 items-center gap-2"
          >
            {children}
          </div>
        </div>
        <div
          ref={pluginActionsRef}
          data-plugin-actions
          className="flex items-center gap-3 empty:hidden pointer-coarse:gap-4 max-md:order-last max-md:basis-full max-md:flex-wrap max-md:py-2 max-md:group-data-[plugins-open=false]/header:hidden phone-landscape:order-none phone-landscape:basis-auto phone-landscape:py-0"
        >
          {pluginActions}
        </div>
        <IconButton
          icon={Puzzle}
          variant={arePluginsOpen ? 'default' : 'ghost'}
          size="sm"
          onClick={togglePlugins}
          aria-label={t('pluginActions')}
          aria-expanded={arePluginsOpen}
          className="hidden max-md:group-has-[[data-plugin-actions]:not(:empty)]/header:flex"
        />
        <div
          ref={actionsRef}
          className="flex items-center gap-3 empty:hidden pointer-coarse:gap-4"
        >
          {actions}
        </div>
        {trailing && (
          <div className="flex items-center gap-3 pointer-coarse:gap-4">
            {trailing}
          </div>
        )}
      </div>
    );
  }
);

export { HeaderBar };
