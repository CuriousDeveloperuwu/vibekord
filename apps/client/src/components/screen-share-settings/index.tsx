import { ResolutionFpsControl } from '@/components/resolution-fps-control';
import { usePublicServerSettings } from '@/features/server/hooks';
import { AUDIO_BITRATES_KBPS } from '@/helpers/audio-gate';
import {
  getRestrictOwnAudioSupport,
  getSuppressLocalAudioPlaybackSupport
} from '@/helpers/get-display-media-support';
import {
  Resolution,
  ScreenContentHint,
  ScreenCursor,
  ScreenDegradationPreference,
  VideoCodec,
  type TDeviceSettings
} from '@/types';
import {
  DEFAULT_BITRATE,
  isNativeScreenCodec,
  streamBitrateBounds
} from '@sharkord/shared';
import {
  Group,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StreamBenchmarkPanel,
  StreamValueSlider,
  Switch
} from '@sharkord/ui';
import { memo, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserGpuWarning } from './browser-gpu-warning';
import { CodecHelpPopover } from './codec-help-popover';
import { H264HighAlert } from './h264-high-alert';
import { RestrictOwnAudioAlert } from './restrict-own-audio-alert';
import { SuppressLocalAudioPlaybackAlert } from './suppress-local-audio-playback-alert';

const codecOptions = [
  { value: VideoCodec.AUTO, label: 'Auto' },
  { value: VideoCodec.VP8, label: 'VP8' },
  { value: VideoCodec.VP9, label: 'VP9' },
  { value: VideoCodec.H264, label: 'H.264' },
  { value: VideoCodec.H264_HIGH, label: 'H.264 High' },
  { value: VideoCodec.AV1, label: 'AV1' }
];
const nativeCodecOptions = codecOptions.filter(({ value }) =>
  isNativeScreenCodec(value)
);

type TScreenShareSettingsProps = {
  values: TDeviceSettings;
  readOnly?: boolean;
  native?: boolean;
  sessionOnly?: boolean;
  onChange: <K extends keyof TDeviceSettings>(
    key: K,
    value: TDeviceSettings[K]
  ) => void;
};

const ScreenShareSettings = memo(
  ({
    values,
    onChange,
    readOnly = false,
    native = false,
    sessionOnly = false
  }: TScreenShareSettingsProps) => {
    const { t } = useTranslation('settings');
    const settings = usePublicServerSettings();
    const isRestrictOwnAudioSupported = useMemo(
      () => getRestrictOwnAudioSupport(),
      []
    );
    const isSuppressLocalAudioPlaybackSupported = useMemo(
      () => getSuppressLocalAudioPlaybackSupport(),
      []
    );
    const bounds = streamBitrateBounds(settings?.webRtcMaxBitrate, native);
    const bitrate = values.screenBitrate ?? DEFAULT_BITRATE;

    const handleFramerateChange = useCallback(
      (value: number) => onChange('screenFramerate', value),
      [onChange]
    );

    const handleResolutionChange = useCallback(
      (value: string) => onChange('screenResolution', value as Resolution),
      [onChange]
    );

    const handleCodecChange = useCallback(
      (value: string) => onChange('screenCodec', value as VideoCodec),
      [onChange]
    );

    const handleCursorChange = useCallback(
      (value: string) => onChange('screenCursor', value as ScreenCursor),
      [onChange]
    );

    const handleContentHintChange = useCallback(
      (value: string) =>
        onChange('screenContentHint', value as ScreenContentHint),
      [onChange]
    );

    const handleDegradationPreferenceChange = useCallback(
      (value: string) =>
        onChange(
          'screenDegradationPreference',
          value as ScreenDegradationPreference
        ),
      [onChange]
    );

    const handleBitrateChange = useCallback(
      (value: number) => onChange('screenBitrate', value),
      [onChange]
    );

    const handleAudioBitrateChange = useCallback(
      (value: string) => onChange('screenAudioBitrate', Number(value)),
      [onChange]
    );

    const handleRestrictOwnAudioChange = useCallback(
      (checked: boolean) => onChange('restrictOwnAudio', checked),
      [onChange]
    );

    const handleSuppressLocalAudioPlaybackChange = useCallback(
      (checked: boolean) => onChange('suppressLocalAudioPlayback', checked),
      [onChange]
    );

    // unknown to the desktop media preferences, so they stay editable next to them
    const localSettings = (
      <>
        <Group label={t('screenAudioBitrateLabel')}>
          <Select
            value={String(values.screenAudioBitrate)}
            onValueChange={handleAudioBitrateChange}
          >
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {AUDIO_BITRATES_KBPS.map((audioBitrate) => (
                  <SelectItem key={audioBitrate} value={String(audioBitrate)}>
                    {audioBitrate} kbps
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Group>
        <Group
          label={t('screenDegradationPreferenceLabel')}
          description={t('screenDegradationPreferenceDesc')}
        >
          <Select
            value={
              values.screenDegradationPreference ??
              ScreenDegradationPreference.AUTO
            }
            onValueChange={handleDegradationPreferenceChange}
          >
            <SelectTrigger className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value={ScreenDegradationPreference.AUTO}>
                  {t('screenDegradationPreferenceAuto')}
                </SelectItem>
                <SelectItem value={ScreenDegradationPreference.BALANCED}>
                  {t('screenDegradationPreferenceBalanced')}
                </SelectItem>
                <SelectItem
                  value={ScreenDegradationPreference.MAINTAIN_FRAMERATE}
                >
                  {t('screenDegradationPreferenceFramerate')}
                </SelectItem>
                <SelectItem
                  value={ScreenDegradationPreference.MAINTAIN_RESOLUTION}
                >
                  {t('screenDegradationPreferenceResolution')}
                </SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </Group>
      </>
    );

    if (readOnly)
      return (
        <>
          <BrowserGpuWarning />
          <p className="text-sm text-muted-foreground">
            Desktop stream preferences: {values.screenResolution} ·{' '}
            {values.screenFramerate} FPS · {values.screenCodec} · {bitrate}{' '}
            kbps. Server limits and codec negotiation still apply.
          </p>
          <StreamBenchmarkPanel
            t={t}
            values={{ ...values, screenBitrate: bitrate }}
          />
          {localSettings}
        </>
      );

    return (
      <>
        {!native && <BrowserGpuWarning />}
        <div className="space-y-3">
          <ResolutionFpsControl
            framerate={values.screenFramerate}
            resolution={values.screenResolution}
            onFramerateChange={handleFramerateChange}
            onResolutionChange={handleResolutionChange}
          />

          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1">
              <Label>{t('codecLabel')}</Label>
              {!native && <CodecHelpPopover />}
            </div>
            <Select
              value={values.screenCodec ?? VideoCodec.AUTO}
              onValueChange={handleCodecChange}
            >
              <SelectTrigger className="w-40">
                <SelectValue placeholder={t('selectCodecPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {(native ? nativeCodecOptions : codecOptions).map(
                    ({ value, label }) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    )
                  )}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </div>

        {!native && values.screenCodec === VideoCodec.H264_HIGH && (
          <H264HighAlert />
        )}

        {!native && (
          <>
            <Group label={t('screenCursorLabel')}>
              <Select
                value={values.screenCursor ?? ScreenCursor.ALWAYS}
                onValueChange={handleCursorChange}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={ScreenCursor.ALWAYS}>
                      {t('screenCursorAlways')}
                    </SelectItem>
                    <SelectItem value={ScreenCursor.MOTION}>
                      {t('screenCursorMotion')}
                    </SelectItem>
                    <SelectItem value={ScreenCursor.NEVER}>
                      {t('screenCursorNever')}
                    </SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Group>

            <Group
              label={t('screenContentHintLabel')}
              description={t('screenContentHintDescription')}
            >
              <Select
                value={values.screenContentHint ?? ScreenContentHint.DETAIL}
                onValueChange={handleContentHintChange}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={ScreenContentHint.DETAIL}>
                      {t('screenContentHintDetail')}
                    </SelectItem>
                    <SelectItem value={ScreenContentHint.MOTION}>
                      {t('screenContentHintMotion')}
                    </SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Group>
          </>
        )}
        <StreamValueSlider
          label={t('maxBitrateLabel')}
          value={bitrate}
          min={bounds.min}
          max={bounds.max}
          step={100}
          scale={1000}
          unit="Mbps"
          disabled={!bounds.supported}
          onChange={handleBitrateChange}
        />

        {!native && !sessionOnly && (
          <StreamBenchmarkPanel
            t={t}
            values={{ ...values, screenBitrate: bitrate }}
          />
        )}

        {!native && localSettings}

        {!native && (
          <>
            <Group
              label={t('restrictOwnAudioLabel')}
              description={t('restrictOwnAudioDesc')}
            >
              {isRestrictOwnAudioSupported ? (
                <Switch
                  checked={!!values.restrictOwnAudio}
                  onCheckedChange={handleRestrictOwnAudioChange}
                />
              ) : (
                <RestrictOwnAudioAlert
                  isSupported={isRestrictOwnAudioSupported}
                />
              )}
            </Group>

            <Group
              label={t('suppressLocalAudioPlaybackLabel')}
              description={t('suppressLocalAudioPlaybackDesc')}
            >
              {isSuppressLocalAudioPlaybackSupported ? (
                <Switch
                  checked={!!values.suppressLocalAudioPlayback}
                  onCheckedChange={handleSuppressLocalAudioPlaybackChange}
                />
              ) : (
                <SuppressLocalAudioPlaybackAlert
                  isSupported={isSuppressLocalAudioPlaybackSupported}
                />
              )}
            </Group>
          </>
        )}
      </>
    );
  }
);

export { ScreenShareSettings };
