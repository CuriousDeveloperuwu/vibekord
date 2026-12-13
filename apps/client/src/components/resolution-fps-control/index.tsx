import { STREAM_MAX_FPS } from '@sharkord/shared';
import {
  Group,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StreamValueSlider
} from '@sharkord/ui';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';

type TResolutionFpsControlProps = {
  resolution: string;
  framerate: number;
  onResolutionChange: (resolution: string) => void;
  onFramerateChange: (framerate: number) => void;
  disabled?: boolean;
};

const ResolutionFpsControl = memo(
  ({
    resolution,
    framerate,
    onResolutionChange,
    onFramerateChange,
    disabled
  }: TResolutionFpsControlProps) => {
    const { t } = useTranslation('settings');

    return (
      <div className="w-full space-y-3">
        <Group label={t('resolutionLabel')}>
          <Select
            value={resolution}
            onValueChange={onResolutionChange}
            disabled={disabled}
          >
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="144p">144p</SelectItem>
                <SelectItem value="240p">240p</SelectItem>
                <SelectItem value="360p">360p</SelectItem>
                <SelectItem value="480p">480p</SelectItem>
                <SelectItem value="720p">720p</SelectItem>
                <SelectItem value="1080p">1080p</SelectItem>
                <SelectItem value="1440p">1440p</SelectItem>
                <SelectItem value="2160p">2160p</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </Group>

        <StreamValueSlider
          label={t('framerateLabel')}
          unit="FPS"
          min={1}
          max={STREAM_MAX_FPS}
          step={1}
          value={framerate}
          disabled={disabled}
          onChange={onFramerateChange}
        />
      </div>
    );
  }
);

export { ResolutionFpsControl };
