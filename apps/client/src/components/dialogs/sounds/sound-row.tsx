import type { SoundType } from '@/features/server/types';
import { getCustomSound, resetCustomSound } from '@/helpers/custom-sounds';
import { playSound, setCustomSound } from '@/helpers/sounds';
import { Button } from '@sharkord/ui';
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

const SoundRow = memo(({ sound }: { sound: SoundType }) => {
  const { t } = useTranslation('dialogs');
  const inputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState<string>();
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let current = true;
    getCustomSound(sound)
      .then((record) => {
        if (current) setName(record?.name);
      })
      .catch(() => {
        // the built-in notification is still available
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [sound]);

  const choose = useCallback(() => inputRef.current?.click(), []);
  const preview = useCallback(() => playSound(sound, true), [sound]);
  const change = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      setBusy(true);
      try {
        await setCustomSound(sound, file);
        setName(file.name);
      } catch {
        toast.error(t('customSoundError'));
      } finally {
        setBusy(false);
      }
    },
    [sound, t]
  );
  const reset = useCallback(async () => {
    setBusy(true);
    try {
      await resetCustomSound(sound);
      setName(undefined);
    } catch {
      toast.error(t('customSoundStorageError'));
    } finally {
      setBusy(false);
    }
  }, [sound, t]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-sm">{t(`soundEvent.${sound}`)}</div>
        <div className="truncate text-xs text-muted-foreground" title={name}>
          {name || t('customSoundDefault')}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="audio/*,.wav,.mp3,.ogg,.m4a,.flac,.opus"
        className="hidden"
        onChange={change}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={preview}
        >
          {t('playSound')}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={choose}
        >
          {t('customSoundChoose')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy || !name}
          onClick={reset}
        >
          {t('customSoundReset')}
        </Button>
      </div>
    </div>
  );
});

export { SoundRow };
