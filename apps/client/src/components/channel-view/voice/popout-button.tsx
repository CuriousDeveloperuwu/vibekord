import {
  closeVoicePopout,
  openVoicePopout,
  useVoicePopout
} from '@/helpers/voice-popout';
import { IconButton, Tooltip } from '@sharkord/ui';
import { PictureInPicture } from 'lucide-react';
import { memo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

const PopoutButton = memo(() => {
  const { t } = useTranslation('topbar');
  const isOpen = !!useVoicePopout();
  const label = t(isOpen ? 'closeVoicePopout' : 'openVoicePopout');

  const handleClick = useCallback(async () => {
    if (isOpen) {
      closeVoicePopout();
      return;
    }

    if (!(await openVoicePopout())) toast.error(t('voicePopoutBlocked'));
  }, [isOpen, t]);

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

export { PopoutButton };
