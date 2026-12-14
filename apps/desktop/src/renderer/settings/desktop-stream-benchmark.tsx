import { isNativeScreenCodec } from '@sharkord/shared';
import {
  BENCHMARK_CODECS,
  Button,
  DetailsSection,
  runStreamBenchmark
} from '@sharkord/ui';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  NATIVE_ENCODER_BACKENDS,
  type TNativeEncoderSelection
} from '../../shared/native-encoder';
import {
  keepBenchmark,
  rankBenchmarks,
  readBenchmarkHistory,
  scoreBenchmark,
  streamCodecs,
  toBenchmarkSettings,
  type TDesktopBenchmarkProfile,
  type TSavedBenchmark
} from './stream-benchmark-results';

const HISTORY_KEY = 'vibekord:desktop-benchmark:v1';
const initialHistory = () => {
  try {
    return readBenchmarkHistory(localStorage.getItem(HISTORY_KEY));
  } catch {
    return [];
  }
};
const codecLabel: Record<TDesktopBenchmarkProfile['codec'], string> = {
  auto: 'Auto',
  'video/H264': 'H.264',
  'video/H264-high': 'H.264 High',
  'video/VP8': 'VP8',
  'video/VP9': 'VP9',
  'video/AV1': 'AV1'
};
const engineLabel = { obs: 'OBS', chromium: 'Chromium' };
const resultLabel = (profile: TDesktopBenchmarkProfile) =>
  `${engineLabel[profile.engine]} · ${codecLabel[profile.codec]}`;

const DesktopStreamBenchmark = memo(
  ({
    profile,
    obsAvailable,
    backend: selectedBackend,
    apply
  }: {
    profile: TDesktopBenchmarkProfile;
    obsAvailable: boolean;
    backend?: TNativeEncoderSelection;
    apply: (result: TSavedBenchmark) => Promise<void>;
  }) => {
    const { t } = useTranslation();
    const [history, setHistory] = useState(initialHistory);
    const [results, setResults] = useState<TSavedBenchmark[]>([]);
    const [failures, setFailures] = useState<string[]>([]);
    const [recommended, setRecommended] = useState<TSavedBenchmark>();
    const [progress, setProgress] = useState<string>();
    const [error, setError] = useState('');
    const [applying, setApplying] = useState(false);
    const currentRun = useRef<AbortController | undefined>(undefined);
    const preview = useRef<HTMLDivElement>(null);

    useEffect(() => () => currentRun.current?.abort(), []);

    const remember = useCallback(
      (result: TSavedBenchmark) => {
        const updated = keepBenchmark(initialHistory(), result);
        setHistory(updated);
        try {
          localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
        } catch {
          setError(t('benchmark.saveFailed'));
        }
      },
      [t]
    );

    const start = useCallback(
      async (compare: boolean) => {
        if (currentRun.current) return;
        const run = new AbortController();
        currentRun.current = run;
        setResults([]);
        setFailures([]);
        setRecommended(undefined);
        setError('');
        const options: TDesktopBenchmarkProfile[] = [];
        if (compare) {
          for (const codec of BENCHMARK_CODECS) {
            options.push({
              ...profile,
              engine: 'chromium',
              codec: streamCodecs[codec]
            });
          }
          if (obsAvailable) {
            options.push({ ...profile, engine: 'obs', codec: 'video/H264' });
            options.push({ ...profile, engine: 'obs', codec: 'video/AV1' });
          }
        } else {
          const obsFallback =
            profile.engine === 'obs' &&
            (profile.codec === 'auto' || !isNativeScreenCodec(profile.codec));
          options.push(
            obsFallback ? { ...profile, codec: 'video/H264' } : profile
          );
        }
        const completed: TSavedBenchmark[] = [];
        try {
          for (const option of options) {
            if (run.signal.aborted) break;
            setProgress(resultLabel(option));
            try {
              const config = toBenchmarkSettings(option);
              let result: TSavedBenchmark;
              if (option.engine === 'obs') {
                const codec = config.codec === 'av1' ? 'av1' : 'h264';
                const requestId = crypto.randomUUID();
                const cancelProbe = () => {
                  window.desktop
                    .cancelNativeEncoderBenchmark?.(requestId)
                    .catch(() => undefined);
                };
                run.signal.addEventListener('abort', cancelProbe, {
                  once: true
                });
                const report = await window.desktop
                  .getNativeEncoderReport?.({
                    requestId,
                    profile: `custom:${option.resolution}:${option.fps}`,
                    bitrate: option.bitrate,
                    codec
                  })
                  .finally(() =>
                    run.signal.removeEventListener('abort', cancelProbe)
                  );
                if (!window.desktop.getNativeEncoderReport)
                  run.signal.removeEventListener('abort', cancelProbe);
                const fps = report?.fps?.[codec];
                const matches = NATIVE_ENCODER_BACKENDS.flatMap((backend) => {
                  const measured = fps?.[backend];
                  if (
                    !compare &&
                    selectedBackend &&
                    selectedBackend !== 'auto' &&
                    selectedBackend !== backend
                  )
                    return [];
                  return measured
                    ? [
                        scoreBenchmark(
                          option,
                          measured,
                          config.width,
                          config.height,
                          backend
                        )
                      ]
                    : [];
                });
                const best = rankBenchmarks(matches)[0];
                if (!best) throw new Error('OBS encoder unavailable');
                result = best;
              } else {
                const measured = await runStreamBenchmark(
                  config,
                  run.signal,
                  preview.current
                );
                if (
                  measured.encodedFps <= 0 ||
                  !measured.width ||
                  !measured.height
                )
                  throw new Error('No measured video');
                const resolved = {
                  ...option,
                  codec: streamCodecs[measured.codec]
                };
                result = scoreBenchmark(
                  resolved,
                  measured.encodedFps,
                  measured.width,
                  measured.height
                );
              }
              if (run.signal.aborted) break;
              completed.push(result);
              setResults([...completed]);
              if (!compare) remember(result);
            } catch {
              if (!run.signal.aborted)
                setFailures((previous) => [...previous, resultLabel(option)]);
            }
          }
          if (compare && !run.signal.aborted) {
            const winner = rankBenchmarks(completed)[0];
            if (winner) {
              setRecommended(winner);
              remember(winner);
            }
          }
        } finally {
          if (currentRun.current === run) {
            currentRun.current = undefined;
            setProgress(undefined);
          }
        }
      },
      [obsAvailable, profile, remember, selectedBackend]
    );

    const runCurrent = useCallback(() => start(false), [start]);
    const runAll = useCallback(() => start(true), [start]);
    const cancel = useCallback(() => currentRun.current?.abort(), []);
    const applyResult = useCallback(
      async (result: TSavedBenchmark) => {
        setError('');
        setApplying(true);
        try {
          await apply(result);
        } catch {
          setError(t('benchmark.applyFailed'));
        } finally {
          setApplying(false);
        }
      },
      [apply, t]
    );

    return (
      <DetailsSection title={t('benchmark.title')}>
        <div className="space-y-3 text-sm">
          <p className="text-xs text-muted-foreground">
            {t('benchmark.description')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!!progress || applying}
              onClick={runCurrent}
            >
              {t('benchmark.testNow')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!!progress || applying}
              onClick={runAll}
            >
              {t('benchmark.testAll')}
            </Button>
            {progress && (
              <Button type="button" size="sm" variant="ghost" onClick={cancel}>
                {t('benchmark.cancel')}
              </Button>
            )}
          </div>
          <div ref={preview} />
          {progress && (
            <p role="status">
              {t('benchmark.running', { candidate: progress })}
            </p>
          )}
          {recommended && (
            <p role="status" className="font-semibold">
              {t('benchmark.recommended', {
                engine: engineLabel[recommended.profile.engine],
                codec: codecLabel[recommended.profile.codec]
              })}
            </p>
          )}
          {results.length > 0 && (
            <ul className="space-y-1">
              {rankBenchmarks(results).map((result) => (
                <li key={resultLabel(result.profile)}>
                  {resultLabel(result.profile)} · {result.score.toFixed(1)}/10 ·{' '}
                  {result.deliveredFps.toFixed(1)} FPS
                </li>
              ))}
            </ul>
          )}
          {failures.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {t('benchmark.unavailable', { candidates: failures.join(', ') })}
            </p>
          )}
          {history.length > 0 && (
            <div className="space-y-2">
              <h4 className="font-medium">{t('benchmark.saved')}</h4>
              <ul className="space-y-2">
                {history.map((result) => (
                  <li
                    key={JSON.stringify([result.profile, result.backend])}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border p-2"
                  >
                    <div>
                      <p>
                        {resultLabel(result.profile)} ·{' '}
                        {result.score.toFixed(1)}/10
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {result.profile.resolution} · {result.profile.fps} FPS ·{' '}
                        {(result.profile.bitrate / 1000).toFixed(1)} Mbps
                        {result.backend && ` · ${result.backend.toUpperCase()}`}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!!progress || applying}
                      onClick={() => applyResult(result)}
                      aria-label={t('benchmark.applyNamed', {
                        candidate: resultLabel(result.profile)
                      })}
                    >
                      {t('benchmark.apply')}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </div>
      </DetailsSection>
    );
  }
);

export { DesktopStreamBenchmark };
