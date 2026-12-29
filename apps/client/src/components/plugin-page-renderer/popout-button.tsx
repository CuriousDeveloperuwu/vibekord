import {
  useActivePluginPage,
  useActiveSidebarPluginPage
} from '@/features/server/hooks';
import {
  closePluginPopout,
  openPluginPopout,
  usePluginPopouts
} from '@/helpers/plugin-popouts';
import { IconButton, Tooltip } from '@sharkord/ui';
import { PictureInPicture } from 'lucide-react';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getPageKey } from './mounted-pages';

type TPluginPopoutButtonProps = {
  title: string;
};

const PluginPopoutButton = memo(({ title }: TPluginPopoutButtonProps) => {
  const { t } = useTranslation('topbar');
  const page = useActivePluginPage();
  const sidebarPage = useActiveSidebarPluginPage();
  const isLive = sidebarPage?.moveLive;
  const popouts = usePluginPopouts();
  const key = page && getPageKey(page);
  const isOpen = popouts.some((popout) => popout.key === key);
  const label = t(isOpen ? 'closePluginPopout' : 'openPluginPopout');

  const handleClick = useCallback(() => {
    if (!page || !key) return;

    if (isOpen) {
      closePluginPopout(key);

      return;
    }

    if (!openPluginPopout(key, page, title, isLive)) {
      toast.error(t('voicePopoutBlocked'));
    }
  }, [page, key, isOpen, title, isLive, t]);

  return (
    <Tooltip content={label}>
      <IconButton
        icon={PictureInPicture}
        variant="ghost"
        size="sm"
        onClick={handleClick}
        aria-label={label}
        className="pointer-coarse:hidden"
      />
    </Tooltip>
  );
});

export { PluginPopoutButton };
