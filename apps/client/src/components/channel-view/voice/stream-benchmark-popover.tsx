import { useVoiceUsersByChannelId } from '@/features/server/hooks';
import { useOwnUserId } from '@/features/server/users/hooks';
import { useVoice } from '@/features/server/voice/hooks';
import { diagnoseReceiver } from '@/helpers/stream-diagnostics';
import { getBenchmarkConsumer } from '@/helpers/voice-debug';
import {
  isNativeCaptureBitrate,
  isNativeCaptureProfile,
  NATIVE_CAPTURE_PROFILES,
  StreamKind,
  type TNativeCaptureProfile
} from '@sharkord/shared';
import { Button, Popover, PopoverContent, PopoverTrigger } from '@sharkord/ui';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useFullscreenPortalContainer } from './hooks/use-fullscreen';
import {
  runStreamBenchmark,
  type TBenchmarkResult,
  type TProgress
} from './stream-benchmark';

// Session-local history survives stopping and restarting either engine.
// No capture data, credentials, device names or results are sent to a service.
let completedRuns: TBenchmarkResult[] = [];
const MAX_RUNS = 100;

const median = (values: (number | null)[]) => {
  const valid = values
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);
  if (!valid.length) return null;
  const middle = Math.floor(valid.length / 2);
  return valid.length % 2
    ? valid[middle]
    : (valid[middle - 1] + valid[middle]) / 2;
};
const fmt = (value: number | null, digits = 1) =>
  value === null ? '—' : value.toFixed(digits);
const engineName = (engine: string) =>
  engine === 'obs' ? 'Native OBS' : 'Chromium';
const compareKey = (run: TBenchmarkResult) =>
  JSON.stringify([
    run.channelId,
    run.remoteId,
    run.profile,
    run.targetBitrateKbps,
    run.codec.toLowerCase(),
    run.fmtp,
    run.audio
  ]);

const StreamBenchmarkPopover = ({
  channelId,
  onOpenChange
}: {
  channelId: number;
  onOpenChange: (open: boolean) => void;
}) => {
  const users = useVoiceUsersByChannelId(channelId);
  const ownId = useOwnUserId();
  const { getOrCreateRefs } = useVoice();
  const container = useFullscreenPortalContainer();
  const senders = users.filter(
    (user) => user.id !== ownId && user.state.sharingScreen
  );
  const [selectedId, setSelectedId] = useState<number>();
  const sender = senders.find(({ id }) => id === selectedId) ?? senders[0];
  const [profile, setProfile] = useState<TNativeCaptureProfile>('1080p60');
  const preset =
    NATIVE_CAPTURE_PROFILES.find(({ id }) => id === profile) ??
    NATIVE_CAPTURE_PROFILES[0];
  const [bitrateInput, setBitrateInput] = useState<string>();
  const bitrate = Number(bitrateInput ?? preset.bitrate);
  const [progress, setProgress] = useState<TProgress>();
  const [results, setResults] = useState(() =>
    completedRuns.filter((run) => run.channelId === channelId)
  );
  const [group, setGroup] = useState<string>();
  const [error, setError] = useState<string>();
  const running = useRef<AbortController | null>(null);
  const latestUsers = useRef(users);
  latestUsers.current = users;
  useEffect(
    () => () => {
      running.current?.abort();
      running.current = null;
    },
    []
  );

  const groups = [...new Set(results.map(compareKey))];
  const activeGroup = group && groups.includes(group) ? group : groups.at(-1);
  const comparable = results.filter((run) => compareKey(run) === activeGroup);
  const start = async () => {
    if (running.current || !sender || !isNativeCaptureBitrate(bitrate)) return;
    const remoteId = sender.id;
    const engine = sender.state.nativeScreenShare ? 'obs' : 'chromium';
    const consumer = getBenchmarkConsumer(remoteId, StreamKind.SCREEN);
    const videoRef = getOrCreateRefs(remoteId).screenShareRef;
    const video = videoRef.current;
    if (!consumer || !video) {
      setError('Open the remote screen share first');
      return;
    }
    const audio = !!getBenchmarkConsumer(remoteId, StreamKind.SCREEN_AUDIO);
    const controller = new AbortController();
    running.current = controller;
    setError(undefined);
    setProgress({ phase: 'warmup', secondsLeft: 15 });
    setSelectedId(remoteId);
    // A hidden/background tab would make presentation FPS incomparable.
    const visibility = () => {
      if (document.visibilityState !== 'visible') controller.abort();
    };
    document.addEventListener('visibilitychange', visibility);
    try {
      const run = await runStreamBenchmark({
        config: {
          channelId,
          remoteId,
          engine,
          profile,
          targetWidth: preset.width,
          targetHeight: preset.height,
          targetFps: preset.fps,
          targetBitrateKbps: bitrate,
          audio
        },
        consumer,
        video,
        signal: controller.signal,
        isCurrent: () => {
          const user = latestUsers.current.find(({ id }) => id === remoteId);
          return (
            !!user?.state.sharingScreen &&
            (user.state.nativeScreenShare ? 'obs' : 'chromium') === engine &&
            videoRef.current === video &&
            getBenchmarkConsumer(remoteId, StreamKind.SCREEN) === consumer &&
            !!getBenchmarkConsumer(remoteId, StreamKind.SCREEN_AUDIO) === audio
          );
        },
        onProgress: (value) => {
          if (running.current === controller) setProgress(value);
        }
      });
      if (running.current !== controller || controller.signal.aborted) return;
      completedRuns = [...completedRuns, run].slice(-MAX_RUNS);
      setResults(
        completedRuns.filter((entry) => entry.channelId === channelId)
      );
      setGroup(compareKey(run));
      toast.success(`${engineName(engine)} benchmark complete`);
    } catch (cause) {
      if (running.current === controller)
        setError(cause instanceof Error ? cause.message : 'Benchmark failed');
    } finally {
      document.removeEventListener('visibilitychange', visibility);
      if (running.current === controller) {
        running.current = null;
        setProgress(undefined);
      }
    }
  };
  const download = () => {
    const runs = results.map((run) => ({
      ...run,
      diagnostics: diagnoseReceiver(run)
    }));
    const blob = new Blob([JSON.stringify({ version: 1, runs }, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'vibekord-real-stream-benchmark.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const clear = () => {
    if (running.current) return;
    completedRuns = completedRuns.filter((run) => run.channelId !== channelId);
    setResults([]);
    setGroup(undefined);
  };
  return (
    <Popover onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button size="sm" variant="ghost" title="Real stream benchmark">
          {progress ? `${progress.secondsLeft}s` : 'Benchmark'}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="center"
        container={container}
        className="w-[min(44rem,calc(100vw-2rem))] max-h-[75vh] overflow-y-auto space-y-3"
      >
        <h4 className="font-medium text-sm">
          OBS vs Chromium · real stream benchmark
        </h4>
        <p className="text-xs text-muted-foreground">
          Use the same sender, source, workload, target profile, bitrate and
          receiver layout. Alternate engines and collect three runs each.
          Warmup: 15 s, measurement: 60 s. Keep the stream visible.
        </p>
        <label className="block text-xs" htmlFor="benchmark-sender">
          Received screen share
        </label>
        <select
          id="benchmark-sender"
          className="w-full rounded border bg-background p-2 text-sm"
          disabled={!!progress || !senders.length}
          value={sender?.id ?? ''}
          onChange={(event) => setSelectedId(Number(event.currentTarget.value))}
        >
          {!senders.length && <option value="">No remote screen share</option>}
          {senders.map((user) => (
            <option key={user.id} value={user.id}>
              {user.name} ·{' '}
              {engineName(user.state.nativeScreenShare ? 'obs' : 'chromium')}
            </option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs" htmlFor="benchmark-profile">
              Sender target profile
            </label>
            <select
              id="benchmark-profile"
              className="w-full rounded border bg-background p-2 text-sm"
              disabled={!!progress}
              value={profile}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (isNativeCaptureProfile(value)) {
                  setProfile(value);
                  setBitrateInput(undefined);
                }
              }}
            >
              {NATIVE_CAPTURE_PROFILES.map(({ id }) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs" htmlFor="benchmark-bitrate">
              Sender target kbit/s
            </label>
            <input
              id="benchmark-bitrate"
              className="w-full rounded border bg-background p-2 text-sm"
              type="number"
              min={500}
              max={100000}
              step={1}
              disabled={!!progress}
              value={bitrateInput ?? preset.bitrate}
              onChange={(event) => setBitrateInput(event.currentTarget.value)}
              aria-invalid={!isNativeCaptureBitrate(bitrate)}
            />
          </div>
        </div>
        {progress ? (
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm">
              {progress.phase === 'warmup' ? 'Warming up' : 'Measuring'} ·{' '}
              {progress.secondsLeft}s
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => running.current?.abort()}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            size="sm"
            className="w-full"
            disabled={!sender || !isNativeCaptureBitrate(bitrate)}
            onClick={() => void start()}
          >
            Run 75-second benchmark
          </Button>
        )}
        {error && (
          <p className="text-sm text-red-500" role="alert">
            {error}
          </p>
        )}
        {results.length > 0 && (
          <>
            <label className="block text-xs" htmlFor="benchmark-group">
              Compare matching test settings
            </label>
            <select
              id="benchmark-group"
              className="w-full rounded border bg-background p-2 text-sm"
              value={activeGroup ?? ''}
              onChange={(event) => setGroup(event.currentTarget.value)}
            >
              {groups.map((key) => {
                const run = results.find((entry) => compareKey(entry) === key)!;
                return (
                  <option key={key} value={key}>
                    User {run.remoteId} · {run.profile} ·{' '}
                    {run.targetBitrateKbps / 1000} Mbps · {run.codec} · audio{' '}
                    {run.audio ? 'on' : 'off'}
                  </option>
                );
              })}
            </select>
            <div className="overflow-x-auto text-xs">
              <table className="w-full text-left tabular-nums">
                <thead>
                  <tr>
                    <th>Median</th>
                    <th>OBS</th>
                    <th>Chromium</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Runs (target 3)</td>
                    {(['obs', 'chromium'] as const).map((engine) => (
                      <td key={engine}>
                        {
                          comparable.filter((run) => run.engine === engine)
                            .length
                        }
                      </td>
                    ))}
                  </tr>
                  {(
                    [
                      ['Received FPS', 'receiveFps'],
                      ['Decoded FPS', 'decodeFps'],
                      ['Presented FPS', 'renderFps'],
                      ['Bitrate kbit/s', 'bitrateKbps'],
                      ['P99 callback gap ms', 'p99GapMs'],
                      ['1% low FPS', 'onePercentLowFps'],
                      ['Gaps >100 ms', 'stallsOver100Ms'],
                      ['Decoder drops', 'framesDropped'],
                      ['WebRTC freezes', 'freezeCount'],
                      ['Lost RTP packets', 'packetsLost'],
                      ['Jitter buffer ms', 'jitterBufferMs']
                    ] as const
                  ).map(([label, key]) => (
                    <tr key={key} className="border-t">
                      <td className="py-1">{label}</td>
                      {(['obs', 'chromium'] as const).map((engine) => (
                        <td key={engine}>
                          {fmt(
                            median(
                              comparable
                                .filter((run) => run.engine === engine)
                                .map((run) => run[key])
                            )
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr className="border-t">
                    <td className="py-1">Received sizes</td>
                    {(['obs', 'chromium'] as const).map((engine) => (
                      <td key={engine}>
                        {[
                          ...new Set(
                            comparable
                              .filter((run) => run.engine === engine)
                              .flatMap((run) => run.resolutions)
                          )
                        ].join(', ') || '—'}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
            {comparable.some(
              (run) =>
                run.resolutions.length !== 1 ||
                run.resolutions[0] !== `${run.targetWidth}x${run.targetHeight}`
            ) && (
              <p className="text-xs text-amber-500">
                At least one run did not deliver the target resolution. Treat it
                as a quality shortfall, not an equal-quality comparison.
              </p>
            )}
            {new Set(comparable.map((run) => run.fmtp)).size > 1 && (
              <p className="text-xs text-amber-500">
                Codec parameters differ between runs. Check the exported fmtp
                values before comparing quality.
              </p>
            )}
            <div className="space-y-2 border-t pt-2 text-xs">
              <h5 className="font-medium">
                Receiver pipeline diagnostics (latest matching run per engine)
              </h5>
              {(['obs', 'chromium'] as const).map((engine) => {
                const run = comparable
                  .filter((entry) => entry.engine === engine)
                  .at(-1);
                if (!run) return null;
                const d = diagnoseReceiver(run);
                const decoders = [
                  ...new Set(
                    [run.initialDecoder, ...run.series.map((s) => s.decoder)]
                      .filter(Boolean)
                      .map(
                        (decoder) =>
                          `${decoder.acceleration} · ${decoder.implementation ?? '—'}`
                      )
                  )
                ];
                return (
                  <div key={engine} className="space-y-1 rounded border p-2">
                    <p className="font-medium">
                      {engineName(engine)} · {run.startedAt}
                    </p>
                    <p>
                      Receive / decode / present: {fmt(run.receiveFps)} /{' '}
                      {fmt(run.decodeFps)} / {fmt(run.renderFps)} FPS
                    </p>
                    <p>
                      Decode time/frame: {fmt(run.decodeMsPerFrame)} ms · RTP
                      loss: {fmt(d.lossPercent, 2)}%
                    </p>
                    <p>
                      Decoder reports (not GPU proof):{' '}
                      {decoders.join('; ') || '—'}
                    </p>
                    {d.hints.length ? (
                      d.hints.map((hint) => <p key={hint}>{hint}</p>)
                    ) : (
                      <p>
                        No threshold crossed in available counters; missing data
                        is not proof of health.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              Target settings are entered manually; received sizes and codec are
              measured. Unknown browser counters are shown as —. Presentation
              intervals are not game FPS or end-to-end latency. JSON includes
              per-second RTP measurements and actual codec parameters.
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={download}>
                Download JSON ({results.length})
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!!progress}
                onClick={clear}
              >
                Clear results
              </Button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
};

export { StreamBenchmarkPopover };
