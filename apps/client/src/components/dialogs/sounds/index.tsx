import type { TDialogBaseProps } from '@/components/dialogs/types';
import { getSoundTypes } from '@/helpers/sounds';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Separator
} from '@sharkord/ui';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';

import { SoundRow } from './sound-row';

const soundRows = getSoundTypes();

const SoundsDialog = memo(({ isOpen, close }: TDialogBaseProps) => {
  const { t } = useTranslation('dialogs');

  return (
    <Dialog open={isOpen} onOpenChange={close}>
      <DialogContent
        className="max-h-[85vh] overflow-hidden p-0 lg:max-w-3xl"
        close={close}
      >
        <div className="flex min-w-0 max-h-[85vh] flex-col">
          <DialogHeader className="border-b border-border px-6 py-5 text-left">
            <div className="flex items-center gap-3">
              <DialogTitle>{t('soundsTitle')}</DialogTitle>
            </div>
          </DialogHeader>

          <div className="overflow-y-auto px-6 py-4">
            <p className="mb-3 text-sm text-muted-foreground">
              {t('customSoundHint')}
            </p>
            <div className="space-y-3">
              {soundRows.map((sound, index) => (
                <div key={sound}>
                  <SoundRow sound={sound} />

                  {index < soundRows.length - 1 && <Separator />}
                </div>
              ))}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
});

export { SoundsDialog };
