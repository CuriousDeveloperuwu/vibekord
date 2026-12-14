import {
  DEFAULT_BITRATE,
  estimateStreamScore,
  getResWidthHeight,
  type TBenchmarkCodec,
  type TBenchmarkMeasurement,
  type TBenchmarkSettings
} from '@sharkord/shared';
import { memo, useEffect, useRef, useState } from 'react';
import { Button } from '../button';
import { DetailsSection } from '../details-section';
import { BENCHMARK_CODECS, runStreamBenchmark } from './stream-benchmark';

type TRunResult = {
  codec: TBenchmarkCodec;
  measurement?: TBenchmarkMeasurement;
  error?: string;
};
const labels: Record<TBenchmarkCodec, string> = {
  auto: 'Auto',
  h264: 'H.264',
  'h264-high': 'H.264 High',
  vp8: 'VP8',
  vp9: 'VP9',
  av1: 'AV1'
};
type TBenchmarkPreferences = {
  screenResolution: string;
  screenFramerate: number;
  screenCodec?: string;
  screenBitrate?: number;
  screenContentHint?: string;
};

type TStreamBenchmarkPanelProps = {
  values: TBenchmarkPreferences;
  t: (
    key: string,
    options: { defaultValue: string; codec?: string; mbps?: string }
  ) => string;
};

const fromSettings = (values: TBenchmarkPreferences): TBenchmarkSettings => {
  const codec = (values.screenCodec ?? 'auto')
    .toLowerCase()
    .replace(/^video\//, '') as TBenchmarkCodec;
  return {
    ...getResWidthHeight(values.screenResolution),
    fps: values.screenFramerate,
    bitrateKbps: values.screenBitrate ?? DEFAULT_BITRATE,
    codec,
    contentHint: values.screenContentHint ?? 'detail'
  };
};

const StreamBenchmarkPanel = memo(
  ({ values, t }: TStreamBenchmarkPanelProps) => {
    const [results, setResults] = useState<TRunResult[]>([]);
    const [tested, setTested] = useState<TBenchmarkSettings>();
    const [running, setRunning] = useState<string>();
    const controller = useRef<AbortController | null>(null);
    const previewRef = useRef<HTMLDivElement>(null);
    useEffect(() => () => controller.current?.abort(), []);
    const config = fromSettings(values);
    const stale = tested && JSON.stringify(config) !== JSON.stringify(tested);
    const start = async (compare: boolean) => {
      if (controller.current) return;
      const abort = new AbortController();
      controller.current = abort;
      setResults([]);
      setTested(config);
      const codecs = compare ? BENCHMARK_CODECS : [config.codec];
      try {
        for (const codec of codecs) {
          if (abort.signal.aborted) break;
          setRunning(labels[codec]);
          let result: TRunResult;
          try {
            result = {
              codec,
              measurement: await runStreamBenchmark(
                { ...config, codec },
                abort.signal,
                previewRef.current
              )
            };
          } catch (error) {
            if (abort.signal.aborted) break;
            result = {
              codec,
              error: error instanceof Error ? error.message : String(error)
            };
          }
          if (!abort.signal.aborted)
            setResults((previous) => [...previous, result]);
        }
      } finally {
        if (controller.current === abort) {
          controller.current = null;
          setRunning(undefined);
        }
      }
    };
    const ranked = tested
      ? [...results].sort((a, b) => {
          const score = (r: TRunResult) =>
            r.measurement
              ? estimateStreamScore(tested, r.measurement).score
              : -1;
          return score(b) - score(a);
        })
      : [];
    return (
      <DetailsSection
        title={t('streamBenchmarkTitle', { defaultValue: 'Stream benchmark' })}
      >
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground text-xs">
            {t('streamBenchmarkDescription', {
              defaultValue:
                'Local WebRTC test with synthetic motion. No screen or audio is shared. Keep this window visible. Each codec is measured separately; results exclude the real server, internet connection and screen capture.'
            })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!!running}
              onClick={() => start(false)}
            >
              {t('streamBenchmarkTestSettings', {
                defaultValue: 'Test current settings'
              })}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!!running}
              onClick={() => start(true)}
            >
              {t('streamBenchmarkCompare', { defaultValue: 'Compare codecs' })}
            </Button>
            {running && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => controller.current?.abort()}
              >
                {t('cancel', { defaultValue: 'Cancel' })}
              </Button>
            )}
          </div>
          <div ref={previewRef} />
          {running && (
            <p role="status">
              {t('streamBenchmarkRunning', {
                defaultValue: 'Testing {{codec}}…',
                codec: running
              })}
            </p>
          )}
          {tested && (
            <p className="text-xs text-muted-foreground">
              {tested.width} × {tested.height} · {tested.fps} FPS ·{' '}
              {(tested.bitrateKbps / 1000).toFixed(1)} Mbit/s
            </p>
          )}
          {stale && (
            <p role="status">
              {t('streamBenchmarkStale', {
                defaultValue:
                  'Settings changed since the test. These results refer to the previous settings.'
              })}
            </p>
          )}
          {tested &&
            ranked.map((result) => {
              const m = result.measurement;
              if (!m)
                return (
                  <div key={result.codec} className="rounded border p-2">
                    <strong>{labels[result.codec]}</strong>
                    <p className="text-xs text-muted-foreground">
                      {result.error}
                    </p>
                  </div>
                );
              const score = estimateStreamScore(tested, m);
              const advice: string[] = [];
              if (score.image < 0.75)
                advice.push(
                  t('streamBenchmarkRaiseBitrate', {
                    defaultValue:
                      'Bitrate budget is low for this resolution and FPS. Increase bitrate toward {{mbps}} Mbit/s, or lower resolution/FPS.',
                    mbps: (score.recommendedKbps / 1000).toFixed(1)
                  })
                );
              if (
                score.delivery < 0.9 ||
                score.stability < 0.75 ||
                score.resolution < 0.95
              )
                advice.push(
                  t('streamBenchmarkReduceLoad', {
                    defaultValue:
                      'The target was not sustained. Lower resolution or frame rate, or test a faster codec.'
                  })
                );
              if (m.limitationReasons.includes('bandwidth'))
                advice.push(
                  t('streamBenchmarkBandwidth', {
                    defaultValue:
                      'Local WebRTC reported a bandwidth limit. Test a lower bitrate; this is not an internet upload measurement.'
                  })
                );
              if (m.limitationReasons.includes('cpu'))
                advice.push(
                  t('streamBenchmarkCpu', {
                    defaultValue:
                      'Encoder reported a CPU limit. Check hardware encoding and reduce encoder workload.'
                  })
                );
              if (
                m.encoder &&
                /openh264|libvpx|libaom|software/i.test(m.encoder)
              )
                advice.push(
                  t('streamBenchmarkSoftware', {
                    defaultValue:
                      'Software encoder detected. Verify hardware acceleration or test another codec.'
                  })
                );
              return (
                <div
                  key={result.codec}
                  className="rounded border p-3 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong>
                      {labels[result.codec]}
                      {result.codec === 'auto' ? ` → ${labels[m.codec]}` : ''}
                    </strong>
                    <strong>{score.score.toFixed(1)}/10</strong>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('streamBenchmarkEstimate', {
                      defaultValue:
                        'Estimated quality score (not a perceptual image measurement)'
                    })}
                  </p>
                  <p>
                    {m.width} × {m.height} · {m.encodedFps.toFixed(1)} encode /{' '}
                    {m.decodedFps.toFixed(1)} decode FPS ·{' '}
                    {(m.bitrateKbps / 1000).toFixed(2)} Mbit/s
                  </p>
                  <p className="text-xs">
                    {t('streamBenchmarkLowFps', {
                      defaultValue: 'Worst 1-second FPS'
                    })}
                    : {m.lowFps.toFixed(1)} ·{' '}
                    {t('streamBenchmarkEncodeTime', {
                      defaultValue: 'Encode time'
                    })}
                    : {m.encodeTimeMs?.toFixed(2) ?? '—'} ms · BPPF:{' '}
                    {score.bitsPerPixelFrame.toFixed(4)}
                  </p>
                  <p className="text-xs">
                    {t('streamBenchmarkEncoder', { defaultValue: 'Encoder' })}:{' '}
                    {m.encoder ?? '—'} ·{' '}
                    {t('streamBenchmarkDecoder', { defaultValue: 'Decoder' })}:{' '}
                    {m.decoder ?? '—'}
                  </p>
                  <p className="text-xs">
                    {t('streamBenchmarkCapture', {
                      defaultValue: 'Synthetic source FPS'
                    })}
                    : {m.captureFps?.toFixed(1) ?? '—'} ·{' '}
                    {t('streamBenchmarkFreezes', {
                      defaultValue: 'Freeze time'
                    })}
                    : {m.freezeSeconds?.toFixed(2) ?? '—'} s
                  </p>
                  <p className="text-xs">
                    {t('streamBenchmarkPowerEfficient', {
                      defaultValue: 'Power-efficient encoder / decoder'
                    })}
                    : {String(m.powerEfficientEncoder ?? '—')} /{' '}
                    {String(m.powerEfficientDecoder ?? '—')}
                  </p>
                  {advice.map((message) => (
                    <p key={message} className="text-xs text-muted-foreground">
                      {message}
                    </p>
                  ))}
                </div>
              );
            })}
        </div>
      </DetailsSection>
    );
  }
);

export { StreamBenchmarkPanel };
