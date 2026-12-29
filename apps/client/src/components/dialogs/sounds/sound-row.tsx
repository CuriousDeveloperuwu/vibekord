import type { SoundType } from '@/features/server/types';
import {
  getCustomSound,
  MAX_SOUND_VOLUME,
  resetCustomSound,
  setCustomSoundVolume,
  soundVolume
} from '@/helpers/custom-sounds';
import { playSound, setCustomSound } from '@/helpers/sounds';
import { Button, Slider } from '@sharkord/ui';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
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
  const [volume, setVolume] = useState(() => soundVolume(undefined));
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let current = true;
    getCustomSound(sound)
      .then((record) => {
        if (!current) return;

        setName(record?.name);
        setVolume(soundVolume(record?.volume));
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
        setVolume(soundVolume(undefined));
      } catch {
        toast.error(t('customSoundError'));
      } finally {
        setBusy(false);
      }
    },
    [sound, t]
  );
  const changeVolume = useCallback(([next]: number[]) => {
    if (next !== undefined) setVolume(next);
  }, []);
  const saveVolume = useCallback(
    async ([next]: number[]) => {
      if (next === undefined) return;

      try {
        await setCustomSoundVolume(sound, next);
      } catch {
        toast.error(t('customSoundVolumeError'));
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

  const sliderValue = useMemo(() => [volume], [volume]);
  const sliderLabels = useMemo(
    () => [t('customSoundVolume', { sound: t(`soundEvent.${sound}`) })],
    [sound, t]
  );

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
      {name && (
        <div className="w-full">
          <Slider
            min={0}
            max={MAX_SOUND_VOLUME}
            step={5}
            value={sliderValue}
            disabled={busy}
            onValueChange={changeVolume}
            onValueCommit={saveVolume}
            thumbLabels={sliderLabels}
            rightSlot={
              <span className="block w-10 text-right text-xs tabular-nums text-muted-foreground">
                {volume}%
              </span>
            }
          />
        </div>
      )}
    </div>
  );
});

export { SoundRow };
