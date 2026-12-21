import {
  diagnosticRef,
  isNativeCaptureBitrate,
  isNativeCaptureCodec,
  isNativeCaptureProfile,
  isNativeCaptureSettingsProfile,
  NATIVE_CAPTURE_CANCELLED,
  NATIVE_CAPTURE_PROFILES,
  type TNativePreviewPacket
} from '@sharkord/shared';
import { app, dialog } from 'electron';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { accessSync, constants } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import {
  isNativeEncoderBackend,
  isNativeEncoderSelection,
  matchesNativeEncoder,
  parseNativeEncoderFps,
  parseNativeEncoderProbe,
  type TNativeEncoderBackend,
  type TNativeEncoderBenchmarkRequest,
  type TNativeEncoderCodec,
  type TNativeEncoderReport,
  type TNativeEncoderResults,
  type TNativeEncoderSelection
} from '../../shared/native-encoder';
import { i18n } from '../i18n';
import { createObsLogger } from '../logs/logger';
import { parseSourceSwitchReply } from './capture-control';
import { parseCaptureGeometry } from './capture-geometry';
import { isKdeDesktop } from './kde-portal-audio';
import {
  createNativeBitratePolicy,
  nativeBitrateCeiling,
  parseNativeFeedback
} from './native-bitrate-policy';
import { matchesNativeCapture } from './quick-stream-model';
import { createSourceLoss } from './source-loss';
import {
  listChromiumAudioProcesses,
  listKdePortalAudioProcesses,
  listNativeAudioApplications,
  listPortalAudioProcesses,
  startNativeAudio,
  startSystemAudio,
  stopSystemAudio
} from './system-audio';
import { createWarmCapture, warmStartCommand } from './warm-capture';
import { createWhipRelay, getWhipEndpoint } from './whip-relay';

const logger = createObsLogger('native-capture');
const START_TIMEOUT_MS = 155_000;
const STOP_TIMEOUT_MS = 45_000;
const nativeCaptureDiagnosticsEnabled =
  import.meta.env?.MAIN_VITE_CAPTURE_DEBUG === '1' ||
  process.env.VIBEKORD_NATIVE_CAPTURE_DEBUG === '1' ||
  process.argv.includes('--vibekord-capture-debug');

// The renderer cannot supply a path, command, arguments, or endpoint.
const packagedRuntime = () =>
  path.join(process.resourcesPath, 'native-capture/runtime');

const windowsRuntime = () =>
  app.isPackaged
    ? packagedRuntime()
    : path.join(app.getAppPath(), 'native/capture/runtime');

const helperPath = () => {
  if (process.platform === 'win32')
    return path.join(windowsRuntime(), 'bin/vibekord-capture.exe');

  return app.isPackaged
    ? path.join(packagedRuntime(), 'bin/vibekord-capture')
    : path.join(app.getAppPath(), 'native/capture/build/vibekord-capture');
};

const canUseNativeCapture = (url: string) => {
  try {
    const windows = process.platform === 'win32' && process.arch === 'x64';
    const wayland =
      process.platform === 'linux' &&
      process.env.XDG_SESSION_TYPE === 'wayland';
    if (!windows && !wayland) return false;

    getWhipEndpoint(url);
    accessSync(helperPath(), constants.X_OK);
    if (windows || app.isPackaged) {
      const runtime = windows ? windowsRuntime() : packagedRuntime();
      accessSync(path.join(runtime, 'runtime-layout-v1'), constants.R_OK);
    }
    return true;
  } catch {
    return false;
  }
};

type TCapture = {
  id: string;
  diagnosticId: string;
  owner: number;
  child: ChildProcess;
  closed: Promise<void>;
  stopping: boolean;
  streaming?: boolean;
  sourceSwitchable?: boolean;
  audioRequested?: boolean;
  switching?: AbortController;
  bitratePending?: number;
  switchReply?: {
    id: string;
    resolve: (success: boolean, cancelled?: boolean) => void;
  };
  backend?: TNativeEncoderBackend;
  stopTimer?: ReturnType<typeof setTimeout>;
  sourceLoss: ReturnType<typeof createSourceLoss>;
  portalAudioAbort?: AbortController;
};

// One helper across all server views. Retain the lease until the process exits.
let capture: TCapture | undefined;
let pending:
  | { owner: number; cancellation: AbortController; done: Promise<void> }
  | undefined;

let probing = false;
let encoderBenchmark: { id: string; abort: AbortController } | undefined;

const spawnCaptureHelper = (args: string[]) => {
  const executable = helperPath();
  return spawn(executable, args, {
    cwd: app.isPackaged ? packagedRuntime() : path.dirname(executable),
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true,
    env: {
      ...process.env,
      ...(app.isPackaged && process.platform === 'linux'
        ? { LD_LIBRARY_PATH: path.join(packagedRuntime(), 'lib') }
        : {}),
      NO_PROXY: '127.0.0.1',
      no_proxy: '127.0.0.1'
    }
  });
};

const warmCapture = createWarmCapture((profile) =>
  spawnCaptureHelper(['--warm-managed', profile])
);
let preferredWarmProfile: string | undefined;
let shuttingDown = false;

const replenishWarmCapture = () => {
  if (!shuttingDown && !capture && !pending && !probing && preferredWarmProfile)
    warmCapture.prime(preferredWarmProfile);
};

// Called only by the trusted desktop shell with its persisted quality profile.
const configureNativeCapturePrewarm = (profile?: string, refresh = false) => {
  const valid =
    profile &&
    (isNativeCaptureProfile(profile) ||
      isNativeCaptureSettingsProfile(profile)) &&
    canUseNativeCapture('http://127.0.0.1')
      ? profile
      : undefined;
  if (preferredWarmProfile === valid && !refresh) return;
  preferredWarmProfile = valid;
  if (!valid) {
    if (!pending) void warmCapture.stop();
  } else replenishWarmCapture();
};

app.on('before-quit', () => {
  shuttingDown = true;
  void warmCapture.stop();
});

const cancelNativeEncoderBenchmark = (id: string) => {
  if (encoderBenchmark?.id === id) encoderBenchmark.abort.abort();
};

// Only the trusted desktop shell can request this diagnostic. Never launch
// another GPU encoder while a managed stream is active or starting.
const runEncoderProbe = (
  codec: TNativeEncoderCodec,
  signal: AbortSignal,
  profile = '720p60',
  bitrate = 4000
) =>
  new Promise<{
    results: TNativeEncoderResults;
    fps: NonNullable<TNativeEncoderReport['fps']>[TNativeEncoderCodec];
  } | null>((resolve) => {
    const executable = helperPath();
    execFile(
      executable,
      ['--hardware-probe', profile, codec, String(bitrate)],
      {
        cwd:
          process.platform === 'win32'
            ? windowsRuntime()
            : app.isPackaged
              ? packagedRuntime()
              : path.dirname(executable),
        env: {
          ...process.env,
          ...(app.isPackaged && process.platform === 'linux'
            ? { LD_LIBRARY_PATH: path.join(packagedRuntime(), 'lib') }
            : {})
        },
        windowsHide: true,
        signal,
        timeout: 60_000,
        killSignal: 'SIGKILL',
        maxBuffer: 256 * 1024,
        encoding: 'utf8',
        shell: false
      },
      (error, stdout) => {
        const results = error ? null : parseNativeEncoderProbe(stdout, codec);
        resolve(
          results
            ? { results, fps: parseNativeEncoderFps(stdout, codec, results) }
            : null
        );
      }
    );
  });

const getNativeEncoderReport = async (
  request?: TNativeEncoderBenchmarkRequest
): Promise<TNativeEncoderReport> => {
  const activeBackend = capture?.stopping ? null : (capture?.backend ?? null);
  const empty = { h264: null, av1: null, activeBackend };
  if (capture || pending || probing) return { ...empty, status: 'busy' };
  if (!canUseNativeCapture('http://127.0.0.1'))
    return { ...empty, status: 'unavailable' };
  probing = true;
  await warmCapture.stop();
  logger.info('OBS encoder probe started', {
    profile: request?.profile ?? '720p60',
    codec: request?.codec ?? 'all'
  });
  const cancellation = new AbortController();
  const onQuit = () => cancellation.abort();
  if (request?.requestId)
    encoderBenchmark = { id: request.requestId, abort: cancellation };
  app.once('before-quit', onQuit);
  try {
    const test = (codec: TNativeEncoderCodec) =>
      runEncoderProbe(
        codec,
        cancellation.signal,
        request?.profile,
        request?.bitrate
      );
    const h264 = request?.codec === 'av1' ? null : await test('h264');
    const av1 =
      cancellation.signal.aborted || request?.codec === 'h264'
        ? null
        : await test('av1');
    logger.info('OBS encoder probe completed', {
      h264: h264?.results,
      av1: av1?.results,
      h264Fps: h264?.fps,
      av1Fps: av1?.fps
    });
    return {
      status: h264 || av1 ? 'ready' : 'failed',
      h264: h264?.results ?? null,
      av1: av1?.results ?? null,
      fps: { h264: h264?.fps, av1: av1?.fps },
      activeBackend: null
    };
  } catch {
    return { ...empty, status: 'failed' };
  } finally {
    app.removeListener('before-quit', onQuit);
    if (encoderBenchmark?.abort === cancellation) encoderBenchmark = undefined;
    probing = false;
    replenishWarmCapture();
  }
};

const stopNativeCapture = async (owner: number, expectedId?: string) => {
  if (expectedId === undefined && pending?.owner === owner) {
    const reservation = pending;
    reservation.cancellation.abort();
    await reservation.done;
    return true;
  }
  const current = capture;
  if (!current || !matchesNativeCapture(current, owner, expectedId))
    return false;

  const logger = createObsLogger('native-capture', current.diagnosticId);
  if (!current.stopping) {
    logger.info('Native capture stop requested');
    current.stopping = true;
    current.sourceLoss.clear();
    current.portalAudioAbort?.abort();
    current.switching?.abort();
    current.switchReply?.resolve(false);
    current.stopTimer = setTimeout(() => {
      logger.warn('native helper stop timed out; terminating');
      current.child.kill('SIGKILL');
    }, STOP_TIMEOUT_MS);
    current.stopTimer.unref();
    try {
      current.child.stdin?.end();
    } catch {
      logger.warn(
        'Native capture stop request failed; waiting for forced cleanup'
      );
    }
  }

  await current.closed;
  return true;
};

type TNativeCaptureTarget = {
  source: string;
  windowsAudio?: 'off' | 'system' | 'application';
  gameCapture?: boolean;
  leagueRoot?: string;
};

const LOCAL_CAPTURE = Symbol('local OBS capture');

const startNativeCapture = async (
  owner: number,
  serverUrl: string,
  token: unknown,
  profile: unknown = '720p60',
  codec: unknown = 'h264',
  bitrate?: unknown,
  audio: unknown = 'off',
  signal?: AbortSignal,
  selection: TNativeEncoderSelection = 'auto',
  onPreviewPacket?: (packet: TNativePreviewPacket) => void,
  pickTarget?: (
    signal: AbortSignal
  ) => Promise<TNativeCaptureTarget | undefined>,
  onClosed?: (captureId: string) => void
) => {
  const diagnosticId = randomUUID();
  const logger = createObsLogger('native-capture', diagnosticId);
  const localCapture = token === LOCAL_CAPTURE;
  if (!isNativeEncoderSelection(selection))
    throw new Error('Unsupported native hardware encoder');
  if (probing) throw new Error('Hardware encoder test is running');
  if (signal?.aborted) throw new Error(NATIVE_CAPTURE_CANCELLED);
  if (
    (!isNativeCaptureProfile(profile) &&
      !isNativeCaptureSettingsProfile(profile)) ||
    !isNativeCaptureCodec(codec)
  ) {
    throw new Error('Unsupported native capture profile or codec');
  }
  const selectedBitrate =
    bitrate === undefined
      ? NATIVE_CAPTURE_PROFILES.find(({ id }) => id === profile)?.bitrate
      : bitrate;
  if (!isNativeCaptureBitrate(selectedBitrate)) {
    throw new Error('Invalid native capture bitrate');
  }
  if (
    !localCapture &&
    (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token))
  ) {
    throw new Error('Invalid native capture token');
  }
  if (
    typeof audio !== 'string' ||
    (audio !== 'off' &&
      audio !== 'system' &&
      audio !== 'auto' &&
      (!audio.startsWith('app:') || audio.length > 260))
  ) {
    throw new Error('Unsupported native audio selection');
  }
  if (capture || pending)
    throw new Error('A native capture helper is already running');
  if (!canUseNativeCapture(serverUrl)) {
    throw new Error(
      'Native OBS requires a supported runtime and HTTPS (or loopback)'
    );
  }
  const executable = helperPath();
  try {
    accessSync(executable, constants.X_OK);
  } catch {
    throw new Error('Native OBS helper is missing; build it with CMake first');
  }

  const windows = process.platform === 'win32';
  if (windows && audio !== 'off' && audio !== 'system' && audio !== 'auto') {
    throw new Error('Windows OBS audio must be approved in the local picker');
  }
  const portalAudio = !windows && audio === 'auto' && !localCapture;
  const linuxAudio = !windows && audio !== 'off' && audio !== 'auto';
  const audioOwner = `native:${owner}`;
  if (linuxAudio && !startNativeAudio(audioOwner, audio)) {
    throw new Error('Selected PipeWire audio is unavailable or already in use');
  }
  const releaseAudio = () => {
    try {
      if (linuxAudio || portalAudio) stopSystemAudio(audioOwner);
    } catch {
      logger.warn('native audio cleanup failed');
    }
  };
  // Reserve before the asynchronous relay bind, including cancellation during bind.
  let finishPending!: () => void;
  const reservation = {
    owner,
    cancellation: new AbortController(),
    done: new Promise<void>((resolve) => {
      finishPending = resolve;
    })
  };
  pending = reservation;
  if (pickTarget && !shuttingDown) warmCapture.prime(profile);
  const started: { capture?: TCapture } = {};
  const onAbort = () => {
    reservation.cancellation.abort();
    if (started.capture)
      void stopNativeCapture(owner, started.capture.id).catch(() =>
        logger.warn('Native capture cancellation failed')
      );
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  if (signal?.aborted) onAbort();
  let selected: TNativeCaptureTarget | undefined;
  if (pickTarget) {
    try {
      selected = await pickTarget(reservation.cancellation.signal);
      if (!selected || reservation.cancellation.signal.aborted) {
        logger.info('Native capture source picker closed', {
          phase: 'source picker dismissed'
        });
        throw new Error(NATIVE_CAPTURE_CANCELLED);
      }
    } catch (error) {
      signal?.removeEventListener('abort', onAbort);
      releaseAudio();
      pending = undefined;
      finishPending();
      if (preferredWarmProfile) replenishWarmCapture();
      else void warmCapture.stop();
      throw error;
    }
  }
  const selectionFinishedAt = performance.now();
  const followTarget = selected?.leagueRoot
    ? `follow:${selected.source}:${Buffer.from(selected.leagueRoot, 'utf8').toString('hex')}`
    : selected?.source;
  const target = selected?.gameCapture ? `game:${followTarget}` : followTarget;
  const windowsAudio = selected?.windowsAudio ?? 'off';
  const shareAudio =
    !localCapture &&
    (windows
      ? audio === 'auto' || windowsAudio !== 'off'
      : linuxAudio || portalAudio);
  let audioArgument = 'off';
  if (shareAudio) {
    audioArgument = portalAudio ? 'venmic-auto' : 'venmic';
    if (windows) {
      audioArgument = 'wasapi-silent';
      if (windowsAudio === 'application') audioArgument = 'wasapi-app';
      if (windowsAudio === 'system') audioArgument = 'wasapi';
    }
  }
  const startingBitrate = localCapture
    ? selectedBitrate
    : nativeBitrateCeiling(selectedBitrate);
  let relay: Awaited<ReturnType<typeof createWhipRelay>> | undefined;
  let child: ReturnType<typeof spawn>;
  let startCommand: string | undefined;
  try {
    if (!localCapture)
      relay = await createWhipRelay(
        serverUrl,
        token,
        (method, status, elapsedMs, whipId) => {
          logger.info('Native WHIP upstream response', {
            method,
            status,
            elapsedMs,
            whipRef: diagnosticRef(whipId)
          });
        }
      );
    if (reservation.cancellation.signal.aborted) {
      await relay?.close();
      throw new Error(NATIVE_CAPTURE_CANCELLED);
    }
  } catch {
    signal?.removeEventListener('abort', onAbort);
    releaseAudio();
    pending = undefined;
    finishPending();
    if (preferredWarmProfile) replenishWarmCapture();
    else void warmCapture.stop();
    if (reservation.cancellation.signal.aborted)
      throw new Error(NATIVE_CAPTURE_CANCELLED);
    throw new Error('Could not prepare WHIP relay');
  }
  try {
    relay?.probeIdle().catch(() => undefined);
    const warmCommand = warmStartCommand({
      local: localCapture,
      codec,
      bitrate: startingBitrate,
      audio: audioArgument,
      port: relay?.port ?? 0,
      backend: selection,
      target,
      token: relay?.token
    });
    if (!warmCommand) await warmCapture.stop();
    const prepared = warmCommand ? await warmCapture.claim(profile) : undefined;
    if (!prepared && reservation.cancellation.signal.aborted)
      throw new Error(NATIVE_CAPTURE_CANCELLED);
    child =
      prepared ??
      spawnCaptureHelper([
        localCapture ? '--local-capture' : '--whip-managed',
        profile,
        codec,
        String(startingBitrate),
        ...(relay ? [audioArgument, String(relay.port)] : []),
        ...(target || selection !== 'auto' ? [selection] : []),
        ...(target ? [target] : [])
      ]);
    startCommand = prepared ? warmCommand : undefined;
  } catch {
    signal?.removeEventListener('abort', onAbort);
    await relay?.close().catch(() => undefined);
    releaseAudio();
    pending = undefined;
    finishPending();
    if (preferredWarmProfile) replenishWarmCapture();
    else void warmCapture.stop();
    if (reservation.cancellation.signal.aborted)
      throw new Error(NATIVE_CAPTURE_CANCELLED);
    throw new Error('Could not launch native OBS capture');
  }
  // The explicitly configured stdio descriptors are pipes. Keep the lease
  // until the child has closed, including asynchronous spawn failures.
  const stdin = child.stdin!;
  const stdout = child.stdout!;
  let finish!: () => void;
  const closed = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const current: TCapture = {
    id: randomUUID(),
    diagnosticId,
    owner,
    child,
    closed,
    stopping: false,
    audioRequested: shareAudio,
    sourceLoss: createSourceLoss(() => {
      stopNativeCapture(owner, current.id).catch(() =>
        logger.warn('Native source-loss stop failed')
      );
    })
  };
  started.capture = current;
  capture = current;
  pending = undefined;
  finishPending();

  // Do not forward arbitrary libobs output or credentials to a renderer or log.
  // Only recognize fixed, versioned protocol markers from our helper.
  const lines = createInterface({ input: stdout });
  const errors = child.stderr && createInterface({ input: child.stderr });
  let reportedErrors = 0;
  const reportObsError = (line: string) => {
    if (reportedErrors >= 20) return;
    const match = /^\[libobs:([123]00)\].{0,220}\b(0x[0-9a-f]{8})\b/i.exec(
      line
    );
    if (!match) return;
    reportedErrors++;
    logger.warn('OBS reported a native error code', {
      level: Number(match[1]),
      code: match[2]
    });
  };
  errors?.on('line', reportObsError);
  child.stderr?.on('error', () =>
    logger.warn('Native OBS diagnostic pipe failed')
  );
  let startPhase = 'helper startup';
  let failureReason: string | undefined;
  let previousProgress:
    { elapsedMs: number; frames: number; bytes: number } | undefined;
  let protocolReady = false;
  let streaming = false;
  let contentSize: { width: number; height: number } | undefined;
  let noHardwareEncoder = false;
  let audioReady = !shareAudio;
  let backend: TNativeEncoderBackend | undefined;
  let shutdown = false;
  let success = false;
  let bitrateControl = false;
  let feedbackTimer: ReturnType<typeof setTimeout> | undefined;
  let bitrateTimeout: ReturnType<typeof setTimeout> | undefined;
  const bitratePolicy = createNativeBitratePolicy(selectedBitrate);
  let appliedBitrate = startingBitrate;
  let bitrateAckTimedOut = false;
  const pollFeedback = async () => {
    try {
      const sample = await relay?.getFeedback();
      if (current.stopping || capture !== current) return;
      const feedback = parseNativeFeedback(sample);
      // keep reading network pressure during a switch or a missing ACK.
      // only one native command may be in flight.
      const canChange =
        !current.switching && current.bitratePending === undefined;
      // Old servers that explicitly do not implement feedback keep their
      // previous configured-bitrate behavior; do not treat a timeout as consent to ramp.
      const legacyFeedback = relay?.feedbackNotImplemented();
      const bitrate = legacyFeedback
        ? canChange && appliedBitrate !== startingBitrate
          ? startingBitrate
          : undefined
        : bitratePolicy.observe(feedback, canChange);
      if (bitrate !== undefined) {
        logger.info('Native upload budget requested', {
          bitrateKbps: bitrate,
          reason: bitratePolicy.reason,
          nackRatio: feedback?.nackRatio,
          probeMs: feedback?.probeMs,
          idleProbeMs: feedback?.idleProbeMs
        });
        current.bitratePending = bitrate;
        bitrateTimeout = setTimeout(() => {
          logger.warn('Native bitrate acknowledgement timed out', {
            bitrateKbps: bitrate
          });
          if (current.bitratePending === bitrate) {
            current.bitratePending = undefined;
            bitrateAckTimedOut = true;
            bitratePolicy.reconcile(appliedBitrate);
          }
        }, 3000);
        stdin.write(`bitrate\t${bitrate}\n`);
      }
    } finally {
      if (!current.stopping && bitrateControl)
        feedbackTimer = setTimeout(pollFeedback, 1000);
    }
  };
  logger.info('Native capture helper launched', {
    profile,
    codec,
    bitrate: startingBitrate,
    backend: selection,
    audio: shareAudio,
    audioMode: audioArgument,
    prewarmed: startCommand !== undefined,
    sourceKind: selected?.source.startsWith('window:')
      ? 'window'
      : target
        ? 'screen'
        : 'portal'
  });
  const forwardPreview = (line: string) => {
    const maxEncodedLength = Math.ceil((2 * 1024 * 1024) / 3) * 4;
    if (
      !onPreviewPacket ||
      !streaming ||
      current.stopping ||
      capture !== current ||
      line.length > maxEncodedLength + 64
    )
      return;
    const [, , time, type, encoded] = line.split('\t', 5);
    const timestamp = Number(time);
    if (
      !Number.isSafeInteger(timestamp) ||
      (type !== 'k' && type !== 'd') ||
      !encoded
    )
      return;
    const data = Buffer.from(encoded, 'base64');
    if (data.length)
      onPreviewPacket({
        captureId: current.id,
        codec,
        timestamp,
        key: type === 'k',
        data
      });
    return;
  };
  errors?.on('line', (line) => {
    if (line.startsWith('managed\tpreview\t')) forwardPreview(line);
  });
  let portalRoutePending = false;
  const routePortalAudio = async (
    kind: string,
    appId: string,
    nodeId: number
  ) => {
    if (
      portalRoutePending ||
      !portalAudio ||
      capture !== current ||
      current.stopping
    )
      return;
    portalRoutePending = true;
    let linked = false;
    const controller = new AbortController();
    current.portalAudioAbort = controller;
    const signal = AbortSignal.any([
      controller.signal,
      current.switching?.signal ?? reservation.cancellation.signal
    ]);
    const stillOwned = () =>
      capture === current && !current.stopping && !signal.aborted;
    try {
      stopSystemAudio(audioOwner);
      if (kind === 'monitor' && stillOwned()) {
        linked = startNativeAudio(audioOwner, 'system');
      } else if (kind === 'window') {
        let exact = listPortalAudioProcesses(appId);
        if (!appId && stillOwned() && nodeId && isKdeDesktop()) {
          try {
            exact = await listKdePortalAudioProcesses(nodeId, signal);
            logger.info('KDE portal audio attribution', {
              matched: exact.length === 1,
              ambiguous: exact.length > 1
            });
          } catch {
            logger.info('KDE portal audio attribution unavailable');
          }
        }
        let selected = exact.length === 1 ? exact[0] : undefined;
        if (!selected && stillOwned()) {
          const processes = listChromiumAudioProcesses().slice(0, 16);
          if (processes.length) {
            const response = await dialog.showMessageBox({
              type: 'question',
              title: i18n.t('portalAudioTitle'),
              message: i18n.t('portalAudioMessage'),
              buttons: [
                i18n.t('portalAudioVideoOnly'),
                ...processes.map(({ name, pid }) => `${name} (${pid})`)
              ],
              defaultId: 0,
              cancelId: 0,
              noLink: true,
              signal: AbortSignal.any([signal, AbortSignal.timeout(35_000)])
            });
            selected = processes[response.response - 1];
          }
        }
        if (selected && stillOwned())
          linked = startSystemAudio(audioOwner, true, selected);
      }
    } catch {
      logger.warn('Native portal audio route unavailable');
    } finally {
      portalRoutePending = false;
      current.portalAudioAbort = undefined;
      if (stillOwned()) {
        logger.info('Native portal audio scope', { kind, linked });
        stdin.write(linked ? 'portal-audio\tok\n' : 'portal-audio\toff\n');
      } else if (linked) stopSystemAudio(audioOwner);
    }
  };
  const ready = new Promise<void>((resolve, reject) => {
    const deadline = setTimeout(() => {
      logger.warn('Native capture start timed out', { phase: startPhase });
      stopNativeCapture(owner, current.id).catch(() =>
        logger.warn('Native capture timeout cleanup failed')
      );
    }, START_TIMEOUT_MS);
    deadline.unref();

    lines.on('line', (line) => {
      if (protocolReady && streaming && !current.stopping) {
        if (
          line === 'managed\tsource-lost\twindow' ||
          line === 'managed\tsource-lost\tleague' ||
          line === 'managed\tsource-lost\tportal-closed'
        ) {
          current.sourceLoss.lost(
            line.endsWith('league'),
            line.endsWith('portal-closed')
          );
          logger.info('Native capture source lost', {
            league: line.endsWith('league')
          });
        } else if (line === 'managed\tsource-recovered') {
          current.sourceLoss.clear();
          logger.info('Native capture source recovered');
        }
      }
      const bitrateReady = /^managed\tbitrate-ready(?:\t(\d+))?$/.exec(line);
      if (bitrateReady) {
        bitrateControl = true;
        const actual = bitrateReady[1]
          ? Number(bitrateReady[1])
          : startingBitrate;
        appliedBitrate = Math.max(500, Math.min(startingBitrate, actual));
        bitratePolicy.reconcile(appliedBitrate);
      }
      const bitrateAck = /^managed\tbitrate-updated(?:\t(\d+))?$/.exec(line);
      if (
        bitrateAck &&
        current.bitratePending !== undefined &&
        (bitrateAck[1]
          ? Number(bitrateAck[1]) === current.bitratePending
          : !bitrateAckTimedOut)
      ) {
        clearTimeout(bitrateTimeout);
        appliedBitrate = current.bitratePending;
        bitrateAckTimedOut = false;
        logger.info('Native upload budget changed', {
          bitrateKbps: appliedBitrate
        });
        current.bitratePending = undefined;
      }
      if (line.startsWith('managed\tpreview\t')) {
        forwardPreview(line);
        return;
      }

      if (line === 'managed\t1') protocolReady = true;
      const portalScope =
        /^managed\tportal-audio\t(monitor|window|unknown)\t([a-zA-Z0-9._-]{0,150})(?:\t([0-9]{1,10}))?$/.exec(
          line
        );
      if (protocolReady && portalScope && portalAudio && !current.stopping) {
        routePortalAudio(
          portalScope[1]!,
          portalScope[2]!,
          Number(portalScope[3] ?? 0)
        ).catch(() =>
          stopNativeCapture(owner, current.id).catch(() => undefined)
        );
      }
      if (protocolReady && line === 'managed\tinitializing-graphics') {
        startPhase = 'graphics initialization';
      }
      if (protocolReady && line === 'managed\tloading-capture-modules') {
        startPhase = 'loading capture modules';
      }
      if (protocolReady && line === 'managed\tstarting-selected-source') {
        startPhase = 'starting selected source';
        logger.info('Native capture is opening the selected source');
      }
      if (protocolReady && line === 'managed\tpicker-created') {
        startPhase = 'source picker created';
        logger.info('Native capture source picker was created');
      }
      if (protocolReady && startPhase === 'source picker created') {
        switch (line) {
          case 'managed\tpicker-confirmed':
            startPhase = 'source confirmed';
            break;
          case 'managed\tpicker-dismissed':
            startPhase = 'source picker dismissed';
            break;
          case 'managed\tpicker-timed-out':
            startPhase = 'source picker timed out';
            break;
          case 'managed\tpicker-supervisor-closed':
            startPhase = 'source picker stopped by desktop';
            break;
        }
        if (startPhase !== 'source picker created')
          logger.info('Native capture source picker closed', {
            phase: startPhase
          });
      }
      if (
        protocolReady &&
        line === 'portal\tselect a monitor or window within 60 seconds'
      ) {
        startPhase = 'source selection';
        logger.info('Native capture is waiting for source selection');
      }
      if (
        protocolReady &&
        !streaming &&
        startPhase === 'source selection' &&
        line === 'managed\tportal-picker-cancelled'
      ) {
        startPhase = 'source picker dismissed';
        logger.info('Native Wayland portal selection cancelled');
      }
      if (protocolReady && line === 'whip\tconnecting to WHIP') {
        startPhase = 'WHIP negotiation';
        logger.info('Native capture is negotiating WHIP');
      }
      if (protocolReady) {
        const module =
          /^module\t([a-z0-9-]{1,48})\t(loaded|missing|open-failed|init-failed)(?:\t(-?\d{1,5}))?$/.exec(
            line
          );
        if (module) {
          const [, name, status, code] = module;
          logger.info('OBS module check', {
            name,
            module: name,
            status,
            code: code === undefined ? undefined : Number(code)
          });
        }
      }
      if (protocolReady) {
        const geometry = parseCaptureGeometry(line);
        if (geometry) {
          logger.info('native capture geometry', geometry);
          if (geometry.kind === 'source-size') {
            contentSize = { width: geometry.width, height: geometry.height };
            if (streaming && !current.stopping)
              relay?.setSourceGeometry(contentSize.width, contentSize.height);
          }
        }
      }
      if (
        protocolReady &&
        !streaming &&
        !current.stopping &&
        line === 'managed\tno-hardware-encoder'
      ) {
        noHardwareEncoder = true;
      }
      if (
        protocolReady &&
        !streaming &&
        line === 'managed\tsource-switch-ready'
      )
        current.sourceSwitchable = !localCapture;
      const switchStage =
        /^managed\tsource-switch-stage\t(no-live-capture|target-invalid|retry|open-failed|no-frame|not-ready|cancelled|ready)$/.exec(
          line
        );
      if (protocolReady && streaming && current.switchReply && switchStage)
        logger.info('Native capture source switch stage', {
          switchId: Number(current.switchReply.id),
          stage: switchStage[1]
        });
      const switched = parseSourceSwitchReply(line);
      if (
        protocolReady &&
        streaming &&
        switched &&
        current.switchReply?.id === switched.id
      )
        current.switchReply.resolve(switched.success, switched.cancelled);
      if (line === 'managed\taudio-enabled' && protocolReady) audioReady = true;
      if (protocolReady && line === 'managed\taudio-samples')
        logger.info('Native OBS received audio samples');
      if (protocolReady && line === 'managed\tgame-capture-ready')
        logger.info('Native OBS Game Capture is ready');
      if (protocolReady && line === 'managed\tgame-capture-fallback')
        logger.warn('Native OBS Game Capture unavailable; using approved WGC');
      if (protocolReady && line === 'managed\tapp-audio-ready')
        logger.info('Native Windows process audio initialized');
      if (protocolReady && line === 'managed\tapp-audio-unavailable')
        logger.warn(
          'Native Windows process audio unavailable; no system fallback'
        );
      const audioPeak = /^managed\tapp-audio-peak\t(0|-[1-9]\d?|-100)$/.exec(
        line
      );
      if (protocolReady && audioPeak)
        logger.info('Native Windows process audio peak', {
          dbfs: Number(audioPeak[1])
        });
      const failure =
        /^managed\tfailure\t(source-inactive|encoder-inactive|whip-stopped|video-stalled|send-stalled|wgc-open-failed|graphics-initialization-failed)\t(-?\d{1,5})$/.exec(
          line
        );
      if (protocolReady && failure) {
        const [, reason, code] = failure;
        failureReason = reason;
        logger.warn('Native capture failed', {
          reason,
          code: Number(code),
          phase: streaming ? 'streaming' : startPhase
        });
      }
      if (protocolReady && streaming) {
        const sample =
          /^managed\tprogress\t(\d{1,15})\t(\d{1,15})\t(\d{1,15})\t(\d{1,15})\t(\d{1,15})$/.exec(
            line
          );
        if (sample) {
          const [
            elapsedMs,
            encodedFrames,
            sentBytes,
            attemptedFrames,
            laggedFrames
          ] = sample.slice(1).map(Number);
          const elapsed = elapsedMs - (previousProgress?.elapsedMs ?? 0);
          const frames = encodedFrames - (previousProgress?.frames ?? 0);
          const bytes = sentBytes - (previousProgress?.bytes ?? 0);
          previousProgress = {
            elapsedMs,
            frames: encodedFrames,
            bytes: sentBytes
          };
          logger.info('native capture progress', {
            elapsedMs,
            encodedFps:
              elapsed > 0 ? Math.round((frames * 1000) / elapsed) : undefined,
            sentKbps:
              elapsed > 0 ? Math.round((bytes * 8) / elapsed) : undefined,
            encodedFrames,
            sentBytes,
            attemptedFrames,
            laggedFrames
          });
        }
      }
      if (
        protocolReady &&
        streaming &&
        line === 'managed\tleague-target-updated'
      )
        logger.info('Native OBS committed a League source with video');
      if (line === 'shutdown\tok') shutdown = true;
      if (
        protocolReady &&
        !streaming &&
        line.startsWith('managed\tencoder\t')
      ) {
        const reported = line.split('\t')[2];
        if (
          isNativeEncoderBackend(reported) &&
          line === `managed\tencoder\t${reported}`
        ) {
          backend = reported;
          if (!matchesNativeEncoder(selection, backend)) {
            void stopNativeCapture(owner, current.id);
          }
        }
      }
      if (
        line === 'whip-managed\tok' ||
        (localCapture && line === 'local-capture\tok')
      )
        success = true;
      // Fixed numeric diagnostics only, no raw helper output or bearer.
      const metrics =
        /^managed\tmetrics\t(\d{1,15})\t(\d{1,15})\t(\d{1,15})\t(\d{1,15})\t(\d{1,15})$/.exec(
          line
        );
      if (protocolReady && streaming && metrics) {
        const [
          afterFirstPacketMs,
          outputFramesTotal,
          attemptedFrames,
          laggedFrames,
          mediaBytes
        ] = metrics.slice(1).map(Number);
        logger.info('native stream totals', {
          profile,
          codec,
          bitrate: selectedBitrate,
          audio: shareAudio,
          afterFirstPacketMs,
          outputFramesTotal,
          attemptedFrames,
          laggedFrames,
          mediaBytes
        });
      }
      if (line === 'managed\tstreaming' && protocolReady && !current.stopping) {
        if (streaming) return;
        if (!audioReady || !matchesNativeEncoder(selection, backend)) {
          void stopNativeCapture(owner, current.id);
          return;
        }
        current.backend = backend;
        streaming = true;
        current.streaming = true;
        if (bitrateControl && relay)
          feedbackTimer = setTimeout(pollFeedback, 1000);
        if (contentSize)
          relay?.setSourceGeometry(contentSize.width, contentSize.height);
        clearTimeout(deadline);
        logger.info('native helper is streaming', {
          startMs: Math.round(performance.now() - selectionFinishedAt),
          prewarmed: startCommand !== undefined,
          profile,
          codec,
          backend,
          bitrate: selectedBitrate,
          audio: shareAudio
        });
        resolve();
      }
    });

    child.once('error', (error: NodeJS.ErrnoException) => {
      logger.warn('native helper process error', { code: error.code });
      void stopNativeCapture(owner, current.id);
    });
    stdin.on('error', () => {
      void stopNativeCapture(owner, current.id);
    });
    child.once('close', async (code, signal) => {
      const wasStopping = current.stopping;
      current.stopping = true;
      current.sourceLoss.clear();
      current.portalAudioAbort?.abort();
      current.switching?.abort();
      clearTimeout(feedbackTimer);
      clearTimeout(bitrateTimeout);
      current.bitratePending = undefined;
      current.switchReply?.resolve(false);
      clearTimeout(deadline);
      clearTimeout(current.stopTimer);
      lines.close();
      errors?.close();
      try {
        await relay?.close();
      } catch {
        logger.warn(
          'WHIP resource cleanup failed; server transport timeout will apply'
        );
      }
      releaseAudio();
      if (capture === current) capture = undefined;
      finish();
      onClosed?.(current.id);
      replenishWarmCapture();
      if (
        code === 0 &&
        shutdown &&
        (success || startPhase === 'source picker dismissed')
      ) {
        logger.info('native helper stopped cleanly');
      } else {
        logger.warn('native helper exited without a confirmed clean shutdown', {
          code,
          signal,
          failureReason,
          phase: streaming ? 'streaming' : startPhase
        });
      }
      if (!streaming) {
        let reason = 'Native OBS capture failed to start';
        if (noHardwareEncoder && !wasStopping)
          reason = 'VIBEKORD_NATIVE_NO_HARDWARE_ENCODER';
        // Never treat ambiguous portal failures, timeouts, or encoder errors
        // as a user cancel. Only the explicit picker/abort protocol is silent.
        if (
          startPhase === 'source picker dismissed' ||
          reservation.cancellation.signal.aborted
        )
          reason = NATIVE_CAPTURE_CANCELLED;
        reject(new Error(reason));
      }
    });
  });

  // Only the relay token and validated local source-switch commands use stdin; the server bearer stays in main.
  // Keep the pipe open until explicit stop or parent death.
  try {
    // No command or bearer is sent until the capture lease and all process
    // supervisors are installed. A warmed worker gets one bounded start.
    if (reservation.cancellation.signal.aborted)
      void stopNativeCapture(owner, current.id);
    else if (startCommand) stdin.write(startCommand);
    else if (relay) stdin.write(`${relay.token}\n`);
    await ready;
    if (signal?.aborted || capture !== current || current.stopping)
      throw new Error('Native OBS capture stopped');
    return current.id;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
};

// Source selection and command authorization stay in the trusted main process.
let switchSequence = 0;
const switchNativeCapture = async (
  owner: number,
  canSwitch: () => boolean,
  pick: (
    audioRequested: boolean,
    signal: AbortSignal
  ) => Promise<TNativeCaptureTarget | undefined>
) => {
  const current = capture;
  if (
    !current ||
    current.owner !== owner ||
    current.stopping ||
    !current.streaming ||
    !current.sourceSwitchable ||
    current.switching ||
    current.bitratePending ||
    !canSwitch()
  )
    return false;
  const controller = new AbortController();
  current.switching = controller;
  const logger = createObsLogger('native-capture', current.diagnosticId);
  try {
    const windows = process.platform === 'win32';
    const target: TNativeCaptureTarget | undefined = windows
      ? await pick(!!current.audioRequested, controller.signal)
      : { source: 'portal', windowsAudio: 'off' };
    if (
      !target ||
      target.leagueRoot ||
      controller.signal.aborted ||
      capture !== current ||
      current.stopping ||
      !canSwitch()
    )
      return false;
    // Manual windows must have an exact process creation identity. No title matching.
    if (
      windows &&
      !/^(?:window:[1-9]\d*:[1-9]\d*:[1-9]\d*|screen:-?\d+:-?\d+)$/.test(
        target.source
      )
    )
      return false;
    const mode =
      windows && current.audioRequested
        ? (target.windowsAudio ?? 'off')
        : 'off';
    if (
      (mode === 'system' && !target.source.startsWith('screen:')) ||
      (mode === 'application' && !target.source.startsWith('window:'))
    )
      return false;
    const id = String(++switchSequence % 1_000_000_000);
    const started = Date.now();
    let sourceKind = 'portal';
    if (windows)
      sourceKind = target.source.startsWith('window:') ? 'window' : 'screen';
    logger.info('Native capture source switch requested', {
      switchId: Number(id),
      sourceKind,
      audioMode: mode,
      gameCapture: !!target.gameCapture
    });
    let cancelled = false;
    const changed = await new Promise<boolean>((resolve) => {
      const finish = (success: boolean, userCancelled = false) => {
        cancelled = userCancelled;
        clearTimeout(timeout);
        current.switchReply = undefined;
        const owned = capture === current && !current.stopping;
        const authorized = owned && canSwitch();
        if (success && owned && !authorized)
          void stopNativeCapture(owner, current.id);
        resolve(success && authorized);
      };
      // The helper has a bounded staging deadline (WGC or portal). No uncertain timeout
      // may leave a subsequently committed unowned capture running.
      const timeout = setTimeout(
        () => {
          logger.warn('Native capture source switch timed out', {
            switchId: Number(id)
          });
          finish(false);
          void stopNativeCapture(owner, current.id);
        },
        windows ? 20_000 : 110_000
      );
      current.switchReply = { id, resolve: finish };
      current.child.stdin!.write(
        `switch\t${id}\t${target.source}\t${mode}\t${target.gameCapture ? 1 : 0}\n`,
        (error) => {
          if (error && current.switchReply?.id === id) {
            logger.warn('Native capture source switch command failed', {
              switchId: Number(id)
            });
            finish(false);
            void stopNativeCapture(owner, current.id);
          }
        }
      );
    });
    logger.info('Native capture source switch finished', {
      switchId: Number(id),
      changed,
      cancelled,
      elapsedMs: Date.now() - started
    });
    if (
      !changed &&
      !cancelled &&
      capture === current &&
      !current.stopping &&
      canSwitch()
    )
      throw new Error('The selected source could not be opened');
    return changed;
  } finally {
    if (current.switching === controller) current.switching = undefined;
  }
};

const getNativeSourceLoss = (owner: number) => {
  const current = capture;
  if (!current || current.owner !== owner || current.stopping) return null;
  const state = current.sourceLoss.get();
  return state ? { ...state, captureId: current.id } : null;
};

const actOnNativeSourceLoss = async (
  owner: number,
  captureId: string,
  action: 'wait' | 'stop'
) => {
  const current = capture;
  if (
    !current ||
    !matchesNativeCapture(current, owner, captureId) ||
    current.stopping ||
    !current.sourceLoss.get()
  )
    return false;
  if (action === 'wait') return current.sourceLoss.wait();
  return stopNativeCapture(owner, captureId);
};

export {
  actOnNativeSourceLoss,
  cancelNativeEncoderBenchmark,
  canUseNativeCapture,
  configureNativeCapturePrewarm,
  getNativeEncoderReport,
  getNativeSourceLoss,
  listNativeAudioApplications,
  LOCAL_CAPTURE,
  nativeCaptureDiagnosticsEnabled,
  startNativeCapture,
  stopNativeCapture,
  switchNativeCapture
};
