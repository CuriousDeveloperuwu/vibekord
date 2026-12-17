import { getDesktopApi } from '@/helpers/desktop-api';
import { Button, Popover, PopoverContent, PopoverTrigger } from '@sharkord/ui';
import { useState, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { useFullscreenPortalContainer } from './hooks/use-fullscreen';

type TScreenShareActionMenuProps = {
  children: ReactElement;
  native: boolean;
  canSwitch: boolean;
  switchSource: () => Promise<void>;
  stop: () => Promise<void>;
  onOpenChange?: (open: boolean) => void;
};

const ScreenShareActionMenu = ({
  children,
  native,
  canSwitch,
  switchSource,
  stop,
  onOpenChange
}: TScreenShareActionMenuProps) => {
  const { t } = useTranslation('common');
  const [open, setOpen] = useState(false);
  const container = useFullscreenPortalContainer();
  const desktop = getDesktopApi();
  const switchSupported = native
    ? !!desktop?.switchNativeCapture
    : !desktop || !!desktop.prepareSourceSwitch;
  const changeOpen = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };
  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="center"
        side="top"
        className="w-52 p-1"
        container={container}
      >
        <Button
          variant="ghost"
          className="w-full justify-start"
          disabled={!canSwitch || !switchSupported}
          onClick={() => {
            changeOpen(false);
            void switchSource();
          }}
        >
          {t('switchScreenShareSource')}
        </Button>
        <Button
          variant="ghost"
          className="w-full justify-start text-destructive"
          onClick={() => {
            changeOpen(false);
            void stop();
          }}
        >
          {t('stopScreenShare')}
        </Button>
      </PopoverContent>
    </Popover>
  );
};

export { ScreenShareActionMenu };
