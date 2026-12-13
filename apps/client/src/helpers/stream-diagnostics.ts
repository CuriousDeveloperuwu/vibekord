import { classifyVideoAcceleration } from './video-acceleration';

// Diagnostics only: never change quality or infer GPU use from the requested mode.
const number = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;
const string = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;
const bool = (value: unknown): boolean | null =>
  typeof value === 'boolean' ? value : null;
const delta = (before: number | null, after: number | null): number | null =>
  before !== null && after !== null && after >= before ? after - before : null;
const fps = (frames: number | null, seconds: number): number | null =>
  frames === null ? null : frames / seconds;

export const readSenderSample = (report: RTCStatsReport) => {
  const media: Record<string, unknown>[] = [];
  for (const raw of report.values()) {
    const stat = raw as Record<string, unknown>;
    if (
      stat.type !== 'outbound-rtp' ||
      (stat.kind ?? stat.mediaType) !== 'video'
    )
      continue;
    const codec =
      typeof stat.codecId === 'string' ? report.get(stat.codecId) : undefined;
    if (
      typeof codec?.mimeType === 'string' &&
      /\/(rtx|red|ulpfec|flexfec-03)$/i.test(codec.mimeType)
    )
      continue;
    media.push(stat);
  }
  // Do not mix independent encodings or silently choose the busiest layer.
  if (media.length !== 1) return null;
  const stat = media[0]!;
  const id = string(stat.id);
  const at = number(stat.timestamp);
  if (!id || at === null) return null;
  const source =
    typeof stat.mediaSourceId === 'string'
      ? report.get(stat.mediaSourceId)
      : undefined;
  const transport =
    typeof stat.transportId === 'string'
      ? report.get(stat.transportId)
      : undefined;
  const pair =
    typeof transport?.selectedCandidatePairId === 'string'
      ? report.get(transport.selectedCandidatePairId)
      : undefined;
  const outgoing = number(pair?.availableOutgoingBitrate);
  const rtt = number(pair?.currentRoundTripTime);
  const implementation = string(stat.encoderImplementation);
  const powerEfficient = bool(stat.powerEfficientEncoder);
  return {
    id,
    at,
    sourceId:
      source?.type === 'media-source' && source.kind === 'video'
        ? string(source.id)
        : null,
    sourceFrames:
      source?.type === 'media-source' && source.kind === 'video'
        ? number(source.frames)
        : null,
    sourceAt:
      source?.type === 'media-source' && source.kind === 'video'
        ? number(source.timestamp)
        : null,
    encoded: number(stat.framesEncoded),
    sent: number(stat.framesSent),
    encodeSeconds: number(stat.totalEncodeTime),
    bytes: number(stat.bytesSent),
    limitation: string(stat.qualityLimitationReason),
    implementation,
    powerEfficient,
    acceleration: classifyVideoAcceleration(implementation, powerEfficient),
    // Connection-wide estimates, not the available bitrate of this one stream.
    availableOutgoingKbps: outgoing === null ? null : outgoing / 1000,
    rttMs: rtt === null ? null : rtt * 1000
  };
};

type TSenderSample = NonNullable<ReturnType<typeof readSenderSample>>;
export const summarizeSenderInterval = (
  before: TSenderSample | null,
  after: TSenderSample | null
) => {
  if (!before || !after || before.id !== after.id) return null;
  const seconds = (after.at - before.at) / 1000;
  // Exclude cached samples, large gaps caused by background throttling and resets.
  if (seconds <= 0 || seconds > 5) return null;
  if (
    (before.encoded !== null &&
      after.encoded !== null &&
      after.encoded < before.encoded) ||
    (before.bytes !== null &&
      after.bytes !== null &&
      after.bytes < before.bytes)
  )
    return null;
  const encoded = delta(before.encoded, after.encoded);
  const sent = delta(before.sent, after.sent);
  const encodeTime = delta(before.encodeSeconds, after.encodeSeconds);
  const bytes = delta(before.bytes, after.bytes);
  const sourceSeconds =
    before.sourceAt !== null && after.sourceAt !== null
      ? (after.sourceAt - before.sourceAt) / 1000
      : null;
  const captured =
    before.sourceId &&
    before.sourceId === after.sourceId &&
    sourceSeconds !== null &&
    sourceSeconds > 0 &&
    sourceSeconds <= 5 &&
    Math.abs(after.sourceAt! - after.at) <= 1000 &&
    Math.abs(before.sourceAt! - before.at) <= 1000
      ? fps(delta(before.sourceFrames, after.sourceFrames), sourceSeconds)
      : null;
  const encodedFps = fps(encoded, seconds);
  const sentFps = fps(sent, seconds);
  const hints: string[] = [];
  if (after.limitation === 'cpu') hints.push('Encoder reports CPU limitation');
  if (after.limitation === 'bandwidth')
    hints.push('Sender reports bandwidth limitation');
  if (
    captured !== null &&
    captured >= 5 &&
    encodedFps !== null &&
    encodedFps < captured * 0.8
  )
    hints.push('Capture-to-encode FPS gap (may be intentional adaptation)');
  if (
    encodedFps !== null &&
    encodedFps >= 5 &&
    sentFps !== null &&
    sentFps < encodedFps * 0.8
  )
    hints.push('Encode-to-send FPS gap (check sender pacing)');
  return {
    seconds,
    capturedFps: captured,
    encodedFps,
    sentFps,
    encodeMsPerFrame:
      encoded && encodeTime !== null ? (encodeTime * 1000) / encoded : null,
    bitrateKbps: bytes === null ? null : (bytes * 8) / seconds / 1000,
    availableOutgoingKbps: after.availableOutgoingKbps,
    rttMs: after.rttMs,
    implementation: after.implementation,
    powerEfficient: after.powerEfficient,
    acceleration: after.acceleration,
    limitation: after.limitation,
    hints
  };
};
export type TSenderDiagnostics = NonNullable<
  ReturnType<typeof summarizeSenderInterval>
>;

type TReceiverEvidence = {
  targetFps: number;
  receiveFps: number | null;
  decodeFps: number | null;
  renderFps: number;
  packetsLost: number | null;
  packetsReceived: number | null;
  decodeMsPerFrame: number | null;
  framesDropped: number | null;
  playbackDroppedFrames: number | null;
  missedCallbacks: number;
  sampleCount: number;
  seconds: number;
  presentationSeconds: number;
};
export const diagnoseReceiver = (run: TReceiverEvidence) => {
  const received = number(run.receiveFps),
    decoded = number(run.decodeFps);
  const rendered = number(run.renderFps),
    target = number(run.targetFps);
  const receivedPackets = number(run.packetsReceived),
    lostPackets = number(run.packetsLost);
  const total =
    receivedPackets !== null && lostPackets !== null
      ? receivedPackets + lostPackets
      : 0;
  const lossPercent =
    total > 0 && lostPackets !== null ? (lostPackets * 100) / total : null;
  const hints: string[] = [];
  // Require a substantially complete benchmark and comparable time windows.
  const usable =
    run.sampleCount >= 45 &&
    run.seconds >= 50 &&
    run.presentationSeconds >= 50 &&
    Math.abs(run.seconds - run.presentationSeconds) <= 3;
  if (!usable)
    return { usable, lossPercent, hints: ['Insufficient comparable samples'] };
  if (
    target !== null &&
    target >= 5 &&
    received !== null &&
    received < target * 0.8
  )
    hints.push(
      'Received FPS below entered target; check sender, source activity and network'
    );
  if (lossPercent !== null && total >= 100 && lossPercent >= 1)
    hints.push('Receiver RTP loss at least 1%; inspect transport');
  if (
    received !== null &&
    received >= 5 &&
    decoded !== null &&
    decoded < received * 0.8
  )
    hints.push(
      'Receive-to-decode FPS gap; inspect decoding and frame dependencies'
    );
  if (
    decoded !== null &&
    decoded >= 5 &&
    rendered !== null &&
    rendered < decoded * 0.8
  )
    hints.push(
      'Decode-to-presentation FPS gap; inspect rendering, refresh rate and layout'
    );
  if ((number(run.framesDropped) ?? 0) > 0)
    hints.push('Inbound RTP dropped frames reported');
  if ((number(run.playbackDroppedFrames) ?? 0) > 0)
    hints.push('Video playback dropped frames reported');
  if (run.missedCallbacks > 0)
    hints.push(
      'Compositor callbacks missed; callback-gap metrics are incomplete'
    );
  return { usable, lossPercent, hints };
};
