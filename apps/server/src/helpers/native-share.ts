import {
  ChannelPermission,
  Permission,
  ServerEvents,
  StreamKind
} from '@sharkord/shared';
import type { Producer, WebRtcTransport } from 'mediasoup/types';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { publishVoicePresence } from '../db/publishers';
import { channelUserCan } from '../db/queries/channels';
import { getUserIdsWithPermission } from '../db/queries/roles';
import { logger } from '../logger';
import type { VoiceRuntime } from '../runtimes/voice';
import { pubsub } from '../utils/pubsub';
import {
  readConsumerStats,
  readProducerStats,
  readWebRtcTransportStats
} from '../utils/read-media-stats';
import { recordServerDiagnostic } from './diagnostics';
import { buildNativeAnswer, parseNativeOffer } from './native-share-sdp';

const TOKEN_LIFETIME_MS = 5 * 60_000;
const CONNECTION_TIMEOUT_MS = 25_000;
const MAX_SESSIONS = 128;
const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

class NativeShareError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

type TSession = {
  id: string;
  userId: number;
  runtime: VoiceRuntime;
  member: NonNullable<ReturnType<VoiceRuntime['getUser']>>;
  hash: string;
  phase: 'issued' | 'starting' | 'active' | 'closed';
  expiresAt: number;
  timer?: ReturnType<typeof setTimeout>;
  transport?: WebRtcTransport;
  feedback?: {
    at: number;
    packets: number;
    nackRatio: number;
    ingressKbps: number;
  };
  published: Map<StreamKind, Producer>;
  geometryAt?: number;
};

const byUser = new Map<number, TSession>();
const byToken = new Map<string, TSession>();
const sameMember = (s: TSession) => s.runtime.getUser(s.userId) === s.member;
const stillCurrent = (s: TSession) =>
  s.phase !== 'closed' && byUser.get(s.userId) === s && sameMember(s);

const publishState = (s: TSession) => {
  void publishVoicePresence(s.runtime, ServerEvents.USER_VOICE_STATE_UPDATE, {
    channelId: s.runtime.id,
    userId: s.userId,
    state: s.runtime.getUserState(s.userId)
  }).catch(() =>
    logger.warn('Native screen share presence publication failed')
  );
};

const endSession = (s: TSession) => {
  if (s.phase === 'closed') return;
  recordServerDiagnostic('info', 'native share closed', {
    whipId: s.id,
    transportId: s.transport?.id
  });
  logger.debug(
    '[OBS WHIP] Ending session: user=%d channel=%d phase=%s ice=%s dtls=%s transportClosed=%s sameMember=%s',
    s.userId,
    s.runtime.id,
    s.phase,
    s.transport?.iceState ?? 'none',
    s.transport?.dtlsState ?? 'none',
    s.transport?.closed ?? false,
    sameMember(s)
  );
  s.phase = 'closed';
  clearTimeout(s.timer);
  if (byUser.get(s.userId) === s) byUser.delete(s.userId);
  byToken.delete(s.hash);
  // Closing our separate transport closes only the OBS producers.
  s.transport?.close();
  if (sameMember(s) && s.published.size) {
    for (const [kind, producer] of s.published) {
      pubsub.publishForChannel(
        s.runtime.id,
        ServerEvents.VOICE_PRODUCER_CLOSED,
        {
          channelId: s.runtime.id,
          remoteId: s.userId,
          kind,
          producerId: producer.id
        }
      );
    }
    if (s.runtime.getUserState(s.userId).nativeScreenShare) {
      s.runtime.updateUserState(s.userId, {
        nativeScreenShare: false,
        nativeScreenContent: null,
        sharingScreen: !!s.runtime.getProducer(StreamKind.SCREEN, s.userId)
      });
      publishState(s);
    }
  }
  s.published.clear();
};

const issueNativeShare = (runtime: VoiceRuntime, userId: number) => {
  const member = runtime.getUser(userId);
  if (!member) throw new NativeShareError(403, 'Join a voice channel first');
  const previous = byUser.get(userId);
  if (previous && stillCurrent(previous) && previous.phase !== 'issued') {
    throw new NativeShareError(409, 'Stop the previous OBS share first');
  }
  if (previous) endSession(previous);
  if (byUser.size >= MAX_SESSIONS)
    throw new NativeShareError(503, 'Too many native share sessions');
  if (
    runtime.hasNativeShareTransport(userId) ||
    runtime.getProducer(StreamKind.SCREEN, userId) ||
    runtime.getProducer(StreamKind.SCREEN_AUDIO, userId)
  ) {
    throw new NativeShareError(409, 'Stop the current screen share first');
  }
  const token = randomBytes(32).toString('hex');
  const s: TSession = {
    id: randomUUID(),
    runtime,
    userId,
    member,
    hash: hashToken(token),
    phase: 'issued',
    expiresAt: Date.now() + TOKEN_LIFETIME_MS,
    published: new Map()
  };
  byUser.set(userId, s);
  byToken.set(s.hash, s);
  s.timer = setTimeout(() => endSession(s), TOKEN_LIFETIME_MS);
  s.timer.unref();
  return { token, expiresAt: s.expiresAt };
};

const stopNativeShare = (runtime: VoiceRuntime, userId: number) => {
  const s = byUser.get(userId);
  if (s?.runtime === runtime) {
    logger.debug('[OBS WHIP] Stop requested user=%d', userId);
    endSession(s);
  }
};

const findByToken = (token: string | undefined) =>
  token && /^[a-f0-9]{64}$/.test(token)
    ? byToken.get(hashToken(token))
    : undefined;

// Claim before reading the HTTP body. Concurrent POSTs with the same token
// cannot allocate two transports. Failed attempts require a fresh token.
const claimNativeShare = (token: string | undefined) => {
  const s = findByToken(token);
  if (
    !s ||
    s.phase !== 'issued' ||
    s.expiresAt <= Date.now() ||
    !stillCurrent(s)
  ) {
    throw new NativeShareError(401, 'Invalid or expired OBS token');
  }
  s.phase = 'starting';
  clearTimeout(s.timer);
  s.timer = setTimeout(() => endSession(s), CONNECTION_TIMEOUT_MS);
  s.timer.unref();
  return s;
};

const assertCurrent = (s: TSession) => {
  if (!stillCurrent(s))
    throw new NativeShareError(409, 'Voice session changed');
};

const checkPermissions = async (s: TSession) => {
  assertCurrent(s);
  const [share, join, channel] = await Promise.all([
    getUserIdsWithPermission([s.userId], Permission.SHARE_SCREEN),
    getUserIdsWithPermission([s.userId], Permission.JOIN_VOICE_CHANNELS),
    channelUserCan(s.runtime.id, s.userId, ChannelPermission.SHARE_SCREEN, {
      ignoreView: true
    })
  ]);
  assertCurrent(s);
  if (!share.includes(s.userId) || !join.includes(s.userId) || !channel) {
    throw new NativeShareError(403, 'Screen sharing is not permitted');
  }
};

const startNativeShare = async (s: TSession, sdp: string) => {
  await checkPermissions(s);
  const offer = parseNativeOffer(sdp, s.runtime.getRouter().rtpCapabilities);
  const { transport, params } = await s.runtime.createTransport();
  s.transport = transport;
  try {
    assertCurrent(s);
    if (!s.runtime.attachNativeShareTransport(s.userId, transport)) {
      throw new NativeShareError(409, 'Another screen share is already active');
    }
    recordServerDiagnostic('info', 'native share attached', {
      whipId: s.id,
      transportId: transport.id
    });
    transport.observer.once('close', () => queueMicrotask(() => endSession(s)));
    transport.on('dtlsstatechange', (state) => {
      logger.debug('[OBS WHIP] DTLS user=%d state=%s', s.userId, state);
      if (state === 'connected') {
        clearTimeout(s.timer);
        // Compact summaries by default; full worker dumps are opt-in.
        const verbose = process.env.SHARKORD_NATIVE_RTP_DEBUG === 'true';
        let sampling = false;
        let samples = 0;
        let keyframesSeen = 0;
        let previousIngress:
          { id: string; packets: number; nackPackets: number } | undefined;
        let lastIngressLog = 0;
        let lastAudioLog = 0;
        let previousAudio:
          { id: string; packets: number; lost: number } | undefined;
        const requests = new Map<string, number>();
        const video = s.published.get(StreamKind.SCREEN);
        const onTrace = (trace: { type: string }) => {
          if (trace.type === 'keyframe') keyframesSeen++;
        };
        video?.on('trace', onTrace);
        void video?.enableTraceEvent(['keyframe']).catch(() => {
          logger.debug('[OBS RTP] keyframe trace unavailable');
        });
        const timer = setInterval(async () => {
          if (sampling || transport.closed) return;
          samples++;
          if (!verbose && samples === 121) stopKeyframeTrace();
          sampling = true;
          try {
            const producer = s.published.get(StreamKind.SCREEN);
            if (!producer || producer.closed) return;
            const producerStats = await readProducerStats(producer);
            const transportStats =
              verbose && samples % 3 === 0
                ? await readWebRtcTransportStats(transport)
                : undefined;
            if (transport.closed || producer.closed) return;
            const inbound = producerStats.find(
              (stat) => stat.type === 'inbound-rtp'
            );
            if (inbound) {
              const { packetCount: packets, nackPacketCount: nackPackets } =
                inbound;
              if (
                previousIngress?.id === producer.id &&
                packets >= previousIngress.packets &&
                nackPackets >= previousIngress.nackPackets
              ) {
                const delta = packets - previousIngress.packets;
                s.feedback = {
                  at: Date.now(),
                  packets: delta,
                  nackRatio: Math.min(
                    1,
                    (nackPackets - previousIngress.nackPackets) /
                      Math.max(delta, 1)
                  ),
                  ingressKbps: Math.round(inbound.bitrate / 1000)
                };
              } else {
                s.feedback = undefined;
              }
              previousIngress = { id: producer.id, packets, nackPackets };
            }
            if (
              s.feedback &&
              Date.now() - lastIngressLog >=
                (s.feedback.nackRatio >= 0.01 ? 5000 : 15000)
            ) {
              lastIngressLog = Date.now();
              recordServerDiagnostic(
                s.feedback.nackRatio >= 0.01 ? 'warn' : 'info',
                'native packet health',
                {
                  media: 'video',
                  direction: 'recv',
                  packetsReceived: s.feedback.packets,
                  nackRatio: s.feedback.nackRatio,
                  bitrateKbps: s.feedback.ingressKbps
                }
              );
            }
            // Ingress health is sampled every second. Viewer diagnostics and
            // keyframe checks stay at the original 3-second cadence.
            if (samples % 3 !== 0) return;
            const audio = s.published.get(StreamKind.SCREEN_AUDIO);
            if (audio && !audio.closed) {
              try {
                const audioStats = await readProducerStats(audio);
                const stat = audioStats.find(
                  (stat) => stat.type === 'inbound-rtp'
                );
                if (stat && !audio.closed && !transport.closed) {
                  const packets = stat.packetCount;
                  const lost = stat.packetsLost;
                  if (
                    previousAudio?.id === audio.id &&
                    packets >= previousAudio.packets &&
                    lost >= previousAudio.lost
                  ) {
                    const received = packets - previousAudio.packets;
                    const missing = lost - previousAudio.lost;
                    const ratio =
                      received + missing > 0
                        ? missing / (received + missing)
                        : 0;
                    if (
                      Date.now() - lastAudioLog >=
                      (ratio >= 0.02 ? 5000 : 15000)
                    ) {
                      lastAudioLog = Date.now();
                      recordServerDiagnostic(
                        ratio >= 0.02 ? 'warn' : 'info',
                        'native packet health',
                        {
                          media: 'audio',
                          direction: 'recv',
                          packetsReceived: received,
                          packetsLost: missing,
                          lossRatio: ratio,
                          bitrateKbps: Math.round(stat.bitrate / 1000)
                        }
                      );
                    }
                  }
                  previousAudio = { id: audio.id, packets, lost };
                }
              } catch {
                /* audio/source may disappear while sampling */
              }
            } else previousAudio = undefined;
            if (!verbose && samples > 120) return;
            if (verbose) {
              logger.debug(
                '[OBS RTP] ingress user=%d %s',
                s.userId,
                JSON.stringify({
                  transport: transportStats,
                  codec: producer.rtpParameters.codecs[0],
                  paused: producer.paused,
                  keyframesSeen,
                  streams: producerStats
                })
              );
            }
            const viewerSummary: string[] = [];
            const viewers = s.runtime
              .getState()
              .users.filter(({ userId }) => userId !== s.userId)
              .slice(0, 5);
            for (const { userId } of viewers) {
              const consumer = s.runtime.getConsumer(
                userId,
                s.userId,
                StreamKind.SCREEN
              );
              if (!consumer || consumer.closed) {
                viewerSummary.push(`${userId}:no-consumer`);
                if (verbose)
                  logger.debug('[OBS RTP] viewer=%d no video consumer', userId);
                continue;
              }
              const viewerTransport = s.runtime.getConsumerTransport(userId);
              const streams = await readConsumerStats(consumer);
              if (transport.closed || consumer.closed) continue;
              const outbound = streams.find(
                (stat) => stat.type === 'outbound-rtp'
              );
              const iceState = viewerTransport?.iceState ?? 'none';
              const dtlsState = viewerTransport?.dtlsState ?? 'none';
              const count = requests.get(consumer.id) ?? 0;
              if (
                dtlsState === 'connected' &&
                (iceState === 'connected' || iceState === 'completed') &&
                !consumer.paused &&
                !consumer.producerPaused &&
                outbound?.packetCount === 0 &&
                count < 3
              ) {
                requests.set(consumer.id, count + 1);
                await consumer
                  .requestKeyFrame()
                  .then(() => {
                    logger.debug(
                      '[OBS RTP] viewer=%d keyframe requested attempt=%d',
                      userId,
                      count + 1
                    );
                  })
                  .catch(() => {
                    logger.debug(
                      '[OBS RTP] viewer=%d keyframe request failed',
                      userId
                    );
                  });
              }
              viewerSummary.push(
                `${userId}:${consumer.paused || consumer.producerPaused ? 'paused' : dtlsState}/${Math.round((outbound?.bitrate ?? 0) / 1000)}kbps`
              );
              if (verbose) {
                logger.debug(
                  '[OBS RTP] viewer=%d %s',
                  userId,
                  JSON.stringify({
                    paused: consumer.paused,
                    producerPaused: consumer.producerPaused,
                    iceState,
                    dtlsState,
                    keyframesSeen,
                    codec: consumer.rtpParameters.codecs[0],
                    streams
                  })
                );
              }
            }
            if (!verbose && (samples === 3 || samples % 15 === 0)) {
              const inbound = producerStats.find(
                (stat) => stat.type === 'inbound-rtp'
              );
              logger.debug(
                '[OBS RTP] user=%d codec=%s ingress=%d kbps keyframes=%d viewers=%s',
                s.userId,
                producer.rtpParameters.codecs[0]?.mimeType ?? 'unknown',
                Math.round((inbound?.bitrate ?? 0) / 1000),
                keyframesSeen,
                viewerSummary.join(', ') || 'none'
              );
            }
          } catch {
            // A viewer may disconnect while a worker request is in flight.
            if (!transport.closed) logger.debug('[OBS RTP] sample unavailable');
          } finally {
            sampling = false;
          }
        }, 1000);
        timer.unref();
        const stopKeyframeTrace = () => {
          video?.off('trace', onTrace);
          if (video && !video.closed) {
            void video.enableTraceEvent([]).catch(() => undefined);
          }
        };
        transport.observer.once('close', () => {
          clearInterval(timer);
          if (verbose || samples < 121) stopKeyframeTrace();
        });
      }
      if (state === 'failed' || state === 'closed') endSession(s);
    });
    transport.on('icestatechange', (state) => {
      logger.debug('[OBS WHIP] ICE user=%d state=%s', s.userId, state);
      if (state === 'disconnected' || state === 'closed') endSession(s);
    });
    transport.observer.once('close', () => {
      logger.debug(
        '[OBS WHIP] Transport closed user=%d phase=%s',
        s.userId,
        s.phase
      );
    });
    await transport.connect({ dtlsParameters: offer.dtlsParameters });
    assertCurrent(s);
    const producers: { kind: StreamKind; producer: Producer }[] = [];
    for (const media of offer.media) {
      const kind =
        media.kind === 'video' ? StreamKind.SCREEN : StreamKind.SCREEN_AUDIO;
      const producer = await transport.produce({
        kind: media.kind,
        rtpParameters: media.rtpParameters,
        appData: { kind, userId: s.userId }
      });
      assertCurrent(s);
      producer.observer.once('close', () =>
        queueMicrotask(() => endSession(s))
      );
      producers.push({ kind, producer });
      producer.observer.once('close', () => {
        logger.debug(
          '[OBS WHIP] Producer closed user=%d kind=%s transportClosed=%s',
          s.userId,
          kind,
          transport.closed
        );
      });
    }
    // Revalidate after the worker requests; a user may have moved or lost
    // permission in the meantime. Do not publish a partially created share.
    await checkPermissions(s);
    const answer = buildNativeAnswer(
      offer,
      params.iceParameters,
      params.iceCandidates,
      transport.dtlsParameters
    );
    assertCurrent(s);
    if (producers.some(({ producer }) => producer.closed))
      throw new NativeShareError(409, 'OBS transport closed');
    for (const { kind, producer } of producers) {
      s.runtime.addProducer(s.userId, kind, producer);
      s.published.set(kind, producer);
    }
    logger.debug(
      '[OBS WHIP] Session accepted user=%d channel=%d',
      s.userId,
      s.runtime.id
    );
    s.phase = 'active';
    s.runtime.updateUserState(s.userId, {
      sharingScreen: true,
      nativeScreenShare: true,
      nativeScreenContent: null
    });
    for (const [kind] of s.published) {
      pubsub.publishForChannel(s.runtime.id, ServerEvents.VOICE_NEW_PRODUCER, {
        channelId: s.runtime.id,
        remoteId: s.userId,
        kind
      });
    }
    publishState(s);
    return { answer, id: s.id };
  } catch (error) {
    // Even if the token timed out while createTransport was in flight, close
    // the newly returned transport (endSession may already have run).
    transport.close();
    throw error;
  }
};

const updateNativeShareGeometry = (
  token: string | undefined,
  id: string,
  width: number,
  height: number
) => {
  const s = findByToken(token);
  if (
    !s ||
    s.id !== id ||
    s.phase !== 'active' ||
    !stillCurrent(s) ||
    s.transport?.closed ||
    !s.published.get(StreamKind.SCREEN) ||
    s.published.get(StreamKind.SCREEN)?.closed
  )
    throw new NativeShareError(404, 'OBS session not found');

  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 32768 ||
    height > 32768
  )
    throw new NativeShareError(400, 'Invalid source dimensions');

  const previous = s.runtime.getUserState(s.userId).nativeScreenContent;
  if (previous?.width === width && previous.height === height) return;
  const now = Date.now();
  if (s.geometryAt !== undefined && now - s.geometryAt < 200)
    throw new NativeShareError(429, 'Source geometry rate limit');
  s.geometryAt = now;
  s.runtime.updateUserState(s.userId, {
    nativeScreenContent: { width, height }
  });
  recordServerDiagnostic('info', 'native share geometry', {
    whipId: s.id,
    width,
    height
  });
  publishState(s);
};

const deleteNativeShare = (token: string | undefined, id: string) => {
  const s = findByToken(token);
  if (!s || s.id !== id || s.phase !== 'active')
    throw new NativeShareError(404, 'OBS session not found');
  endSession(s);
  logger.debug('[OBS WHIP] DELETE completed user=%d', s.userId);
  recordServerDiagnostic('info', 'whip delete', { whipId: id, status: 200 });
};

const getNativeShareFeedback = (token: string | undefined, id: string) => {
  const session = findByToken(token);
  if (
    !session ||
    session.id !== id ||
    session.phase !== 'active' ||
    !stillCurrent(session) ||
    !session.transport ||
    session.transport.closed
  )
    throw new NativeShareError(404, 'OBS session not found');
  const feedback = session.feedback;
  if (!feedback || Date.now() - feedback.at > 5000) return null;
  return { v: 1, ...feedback };
};

export {
  claimNativeShare,
  deleteNativeShare,
  endSession,
  getNativeShareFeedback,
  issueNativeShare,
  NativeShareError,
  startNativeShare,
  stopNativeShare,
  updateNativeShareGeometry
};
