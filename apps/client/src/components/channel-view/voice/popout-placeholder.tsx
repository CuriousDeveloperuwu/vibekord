import { closeVoicePopout } from '@/helpers/voice-popout';
import { Button } from '@sharkord/ui';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';

const PopoutPlaceholder = memo(() => {
  const { t } = useTranslation('topbar');

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
      <p className="text-sm text-muted-foreground">{t('voicePopoutActive')}</p>
      <Button size="sm" variant="secondary" onClick={closeVoicePopout}>
        {t('closeVoicePopout')}
      </Button>
    </div>
  );
});

export { PopoutPlaceholder };
