import {
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  type TIconButtonSize
} from '@sharkord/ui';
import { SlidersHorizontal } from 'lucide-react';
import {
  memo,
  useCallback,
  type ChangeEvent,
  type SyntheticEvent
} from 'react';
import { useTranslation } from 'react-i18next';
import { useFullscreenPortalContainer } from '../hooks/use-fullscreen';
import {
  cropRatios,
  defaultPresentation,
  presentationModes,
  type TCropRatio,
  type TPresentationMode,
  type TPresentationPreferences
} from './model';

type TPresentationButtonProps = {
  prefs: TPresentationPreferences;
  update: (patch: Partial<TPresentationPreferences>) => void;
  fallback: boolean;
  cropActive: boolean;
  sourceGeometryKnown?: boolean;
  size: TIconButtonSize;
  className?: string;
};

const stop = (event: SyntheticEvent) => event.stopPropagation();

export const PresentationButton = memo(
  ({
    prefs,
    update,
    fallback,
    cropActive,
    sourceGeometryKnown = false,
    size,
    className
  }: TPresentationButtonProps) => {
    const { t } = useTranslation('common');
    const fullscreenContainer = useFullscreenPortalContainer();
    const active =
      prefs.mode !== 'off' ||
      cropActive ||
      (!sourceGeometryKnown && prefs.contentRatio !== 'original');
    const labels = {
      off: t('streamPresentationOff'),
      nis: 'NVIDIA NIS',
      fsr: 'AMD FSR 1.0',
      cas: 'AMD CAS'
    };
    const handleMode = useCallback(
      (event: ChangeEvent<HTMLSelectElement>) =>
        update({ mode: event.currentTarget.value as TPresentationMode }),
      [update]
    );
    const handleContentRatio = useCallback(
      (event: ChangeEvent<HTMLSelectElement>) =>
        update({ contentRatio: event.currentTarget.value as TCropRatio }),
      [update]
    );
    const handleRatio = useCallback(
      (event: ChangeEvent<HTMLSelectElement>) =>
        update({ ratio: event.currentTarget.value as TCropRatio }),
      [update]
    );
    const handleSharpness = useCallback(
      (event: ChangeEvent<HTMLInputElement>) =>
        update({ sharpness: event.currentTarget.valueAsNumber }),
      [update]
    );
    const handleHorizontal = useCallback(
      (event: ChangeEvent<HTMLInputElement>) =>
        update({ x: event.currentTarget.valueAsNumber }),
      [update]
    );
    const handleVertical = useCallback(
      (event: ChangeEvent<HTMLInputElement>) =>
        update({ y: event.currentTarget.valueAsNumber }),
      [update]
    );
    const reset = useCallback(() => update(defaultPresentation), [update]);

    return (
      <Popover>
        <PopoverTrigger asChild>
          <IconButton
            variant={active ? 'primary' : 'ghost'}
            icon={SlidersHorizontal}
            size={size}
            className={className}
            title={t('streamPresentation')}
            aria-label={t('streamPresentation')}
            onMouseDown={stop}
            onClick={stop}
            onDoubleClick={stop}
          />
        </PopoverTrigger>
        <PopoverContent
          container={fullscreenContainer}
          side="top"
          className="w-64 space-y-3"
          onClick={stop}
          onMouseDown={stop}
          onMouseMove={stop}
          onMouseUp={stop}
          onDoubleClick={stop}
          onWheel={stop}
          onContextMenu={stop}
        >
          <label className="flex flex-col gap-1 text-sm">
            {t('streamPresentationUpscale')}
            <select
              className="bg-background text-foreground rounded border p-1.5"
              value={prefs.mode}
              onChange={handleMode}
            >
              {presentationModes.map((mode) => (
                <option key={mode} value={mode}>
                  {labels[mode]}
                </option>
              ))}
            </select>
          </label>
          <div className="space-y-1">
            <div className="flex justify-between text-sm">
              <span>{t('streamPresentationSharpness')}</span>
              <span>{prefs.sharpness}%</span>
            </div>
            <input
              type="range"
              className="w-full accent-primary"
              aria-label={t('streamPresentationSharpness')}
              value={prefs.sharpness}
              min={0}
              max={100}
              step={1}
              disabled={prefs.mode === 'off'}
              onChange={handleSharpness}
            />
          </div>
          {fallback && prefs.mode !== 'off' && (
            <p role="status" className="text-muted-foreground text-xs">
              {t('streamPresentationFallback')}
            </p>
          )}
          {!sourceGeometryKnown && (
            <label className="flex flex-col gap-1 text-sm">
              {t('streamPresentationContentRatio')}
              <select
                className="bg-background text-foreground rounded border p-1.5"
                value={prefs.contentRatio}
                onChange={handleContentRatio}
              >
                {cropRatios.map((ratio) => (
                  <option key={ratio} value={ratio}>
                    {ratio === 'original'
                      ? t('streamPresentationOriginal')
                      : ratio}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm">
            <span className="flex items-center justify-between">
              {t('streamPresentationCrop')}
              {!cropActive && prefs.ratio !== 'original' && (
                <span className="text-muted-foreground text-xs">
                  {t('streamPresentationOriginal')}
                </span>
              )}
            </span>
            <select
              className="bg-background text-foreground rounded border p-1.5"
              value={prefs.ratio}
              onChange={handleRatio}
            >
              {cropRatios.map((ratio) => (
                <option key={ratio} value={ratio}>
                  {ratio === 'original'
                    ? t('streamPresentationOriginal')
                    : ratio}
                </option>
              ))}
            </select>
          </label>
          {cropActive && (
            <>
              <div className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span>{t('streamPresentationHorizontal')}</span>
                  <span>{prefs.x}%</span>
                </div>
                <input
                  type="range"
                  className="w-full accent-primary"
                  aria-label={t('streamPresentationHorizontal')}
                  value={prefs.x}
                  min={0}
                  max={100}
                  step={1}
                  onChange={handleHorizontal}
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span>{t('streamPresentationVertical')}</span>
                  <span>{prefs.y}%</span>
                </div>
                <input
                  type="range"
                  className="w-full accent-primary"
                  aria-label={t('streamPresentationVertical')}
                  value={prefs.y}
                  min={0}
                  max={100}
                  step={1}
                  onChange={handleVertical}
                />
              </div>
            </>
          )}
          <button
            type="button"
            className="text-primary text-sm hover:underline"
            onClick={reset}
          >
            {t('streamPresentationReset')}
          </button>
        </PopoverContent>
      </Popover>
    );
  }
);
