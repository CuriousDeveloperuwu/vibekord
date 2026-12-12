import type {
  DtlsFingerprint,
  DtlsParameters,
  IceCandidate,
  IceParameters,
  RtpCapabilities,
  RtpCodecParameters,
  RtpHeaderExtensionParameters,
  RtpParameters
} from 'mediasoup/types';

// Deliberately narrow WHIP ingest: one H.264 or AV1 video track and at most one
// Opus audio track, one BUNDLE transport, no simulcast or ICE restarts.
// This parser handles the SDP subset emitted by OBS/libdatachannel; it is
// not a general-purpose JSEP implementation.
class NativeShareSdpError extends Error {}

function requireSdp(condition: unknown, message: string): asserts condition {
  if (!condition) throw new NativeShareSdpError(message);
}

type TNativeMedia = {
  kind: 'audio' | 'video';
  mid: string;
  rtpParameters: RtpParameters;
  rsize: boolean;
};

type TNativeOffer = {
  media: TNativeMedia[];
  bundle: string[];
  dtlsParameters: DtlsParameters;
};

const attribute = (lines: string[], name: string) => {
  const prefix = `a=${name}:`;
  // SDP may contain multiple grouping semantics (e.g. BUNDLE and LS).
  // This ingest uses one BUNDLE transport; unrelated groups are ignored.
  const matches = lines.filter(
    (line) =>
      line.startsWith(prefix) &&
      (name !== 'group' || line.startsWith('a=group:BUNDLE '))
  );
  requireSdp(matches.length <= 1, `Repeated ${name}`);
  return matches[0]?.slice(prefix.length);
};

const parameters = (value: string): Record<string, string | number> => {
  const pairs: [string, string | number][] = [];
  for (const raw of value.split(';')) {
    if (!raw.trim()) continue;
    const match = /^([a-z0-9-]+)\s*=\s*([a-zA-Z0-9+/=_.-]+)$/.exec(raw.trim());
    requireSdp(match, 'Invalid codec parameter');
    const name = match[1]!;
    const val = match[2]!;
    requireSdp(
      !pairs.some(([key]) => key === name),
      'Repeated codec parameter'
    );
    // The H.264 profile is a hex string even when it contains only digits.
    const parsed =
      name !== 'profile-level-id' && /^\d+$/.test(val) ? Number(val) : val;
    requireSdp(
      typeof parsed !== 'number' || Number.isSafeInteger(parsed),
      'Invalid numeric parameter'
    );
    pairs.push([name, parsed]);
  }
  return Object.fromEntries(pairs);
};

const parseNativeOffer = (sdp: string, caps: RtpCapabilities): TNativeOffer => {
  const lines = sdp.split(/\r?\n/).filter(Boolean);
  requireSdp(
    lines.length <= 512 &&
      lines.every((line) => /^[\x20-\x7e]+$/.test(line) && line.length <= 4096),
    'Invalid SDP lines'
  );
  const session: string[] = [];
  const sections: string[][] = [];
  for (const line of lines) {
    if (line.startsWith('m=')) sections.push([line]);
    else (sections.at(-1) ?? session).push(line);
  }
  requireSdp(session.includes('v=0'), 'Unsupported SDP version');
  requireSdp(!session.includes('a=ice-lite'), 'The sender must use full ICE');
  requireSdp(
    sections.length >= 1 && sections.length <= 2,
    'One video and optional audio track required'
  );
  const bundleLine = attribute(session, 'group');
  requireSdp(
    bundleLine && bundleLine.startsWith('BUNDLE '),
    'BUNDLE is required'
  );
  const bundle = bundleLine.slice(7).split(/ +/);
  requireSdp(
    new Set(bundle).size === sections.length &&
      bundle.length === sections.length,
    'Invalid BUNDLE group'
  );

  const transportAttribute = (media: string[], name: string) =>
    attribute(media, name) ?? attribute(session, name);
  let fingerprint: DtlsFingerprint | undefined;
  let iceCredentials: string | undefined;
  const usedSsrcs = new Set<number>();
  const usedMids = new Set<string>();
  const usedPayloads = new Set<number>();
  const usedKinds = new Set<string>();
  const media: TNativeMedia[] = [];

  for (const section of sections) {
    const [kind, port, protocol, ...payloads] = section[0]!
      .slice(2)
      .split(/ +/);
    requireSdp(kind === 'audio' || kind === 'video', 'Unsupported media kind');
    requireSdp(
      !usedKinds.has(kind),
      'Multiple tracks of the same kind are unsupported'
    );
    usedKinds.add(kind);
    requireSdp(
      port &&
        /^\d+$/.test(port) &&
        Number(port) > 0 &&
        Number(port) <= 65535 &&
        protocol === 'UDP/TLS/RTP/SAVPF',
      'Unsupported media transport'
    );
    requireSdp(section.includes('a=rtcp-mux'), 'RTCP multiplexing is required');
    const directions = ['sendonly', 'sendrecv', 'recvonly', 'inactive'];
    const direction =
      directions.find((dir) => section.includes(`a=${dir}`)) ??
      directions.find((dir) => session.includes(`a=${dir}`));
    requireSdp(
      direction === 'sendonly' || direction === 'sendrecv',
      'Media must be sending'
    );
    requireSdp(
      !section.some((line) => /^a=(simulcast|rid|ssrc-group):/.test(line)),
      'Simulcast and RTX SSRC groups are unsupported in this initial OBS mode'
    );
    const mid = attribute(section, 'mid');
    requireSdp(
      mid &&
        /^[a-zA-Z0-9_.-]{1,32}$/.test(mid) &&
        bundle.includes(mid) &&
        !usedMids.has(mid),
      'Invalid media MID'
    );
    usedMids.add(mid);

    const setup = transportAttribute(section, 'setup');
    requireSdp(
      setup === 'actpass' || setup === 'active',
      'Unsupported DTLS role'
    );
    const fp = transportAttribute(section, 'fingerprint');
    const match = /^sha-256 ((?:[0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2})$/.exec(
      fp ?? ''
    );
    requireSdp(match, 'SHA-256 DTLS fingerprint required');
    const value = match[1]!.toUpperCase();
    requireSdp(
      !fingerprint || fingerprint.value === value,
      'BUNDLE fingerprints differ'
    );
    fingerprint = { algorithm: 'sha-256', value };
    const ufrag = transportAttribute(section, 'ice-ufrag');
    const pwd = transportAttribute(section, 'ice-pwd');
    requireSdp(
      ufrag &&
        /^[A-Za-z0-9+/]{4,256}$/.test(ufrag) &&
        pwd &&
        /^[A-Za-z0-9+/]{22,256}$/.test(pwd),
      'Invalid ICE credentials'
    );
    const ice = `${ufrag}:${pwd}`;
    requireSdp(
      !iceCredentials || iceCredentials === ice,
      'BUNDLE ICE credentials differ'
    );
    iceCredentials = ice;

    const ssrcs = new Set<number>();
    let cname: string | undefined;
    for (const line of section) {
      if (!line.startsWith('a=ssrc:')) continue;
      const ssrcLine = /^a=ssrc:(\d+) (.+)$/.exec(line);
      requireSdp(ssrcLine, 'Invalid SSRC');
      const ssrc = Number(ssrcLine[1]);
      requireSdp(
        Number.isInteger(ssrc) && ssrc > 0 && ssrc <= 0xffffffff,
        'Invalid SSRC'
      );
      ssrcs.add(ssrc);
      const attr = ssrcLine[2]!;
      if (attr.startsWith('cname:')) cname = attr.slice(6).slice(0, 255);
    }
    requireSdp(ssrcs.size === 1, 'Exactly one SSRC per track required');
    const ssrc = [...ssrcs][0]!;
    requireSdp(!usedSsrcs.has(ssrc), 'Duplicate SSRC');
    usedSsrcs.add(ssrc);

    let codec: RtpCodecParameters | undefined;
    for (const rawPt of payloads) {
      requireSdp(
        /^\d+$/.test(rawPt) && Number(rawPt) <= 127,
        'Invalid RTP payload type'
      );
      const payloadType = Number(rawPt);
      const mapping = section.find((line) =>
        line.startsWith(`a=rtpmap:${rawPt} `)
      );
      if (!mapping) continue;
      const format = mapping.slice(`a=rtpmap:${rawPt} `.length).toLowerCase();
      const mimeType =
        kind === 'video'
          ? format === 'h264/90000'
            ? 'video/H264'
            : format === 'av1/90000'
              ? 'video/AV1'
              : undefined
          : format === 'opus/48000/2'
            ? 'audio/opus'
            : undefined;
      if (!mimeType) continue;
      const fmtp = section.find((line) => line.startsWith(`a=fmtp:${rawPt} `));
      const offered = parameters(fmtp?.slice(`a=fmtp:${rawPt} `.length) ?? '');
      const selectedParams: Record<string, string | number> = {};
      if (mimeType === 'video/H264') {
        if (offered['packetization-mode'] !== 1) continue;
        const profile = String(
          offered['profile-level-id'] ?? '42e01f'
        ).toLowerCase();
        if (!/^(42e0|6400|640c|4d00)[0-9a-f]{2}$/.test(profile)) continue;
        selectedParams['packetization-mode'] = 1;
        selectedParams['profile-level-id'] = profile;
        if (offered['level-asymmetry-allowed'] === 1)
          selectedParams['level-asymmetry-allowed'] = 1;
      } else if (mimeType === 'video/AV1') {
        // AV1 Main profile only. Do not invent capabilities not offered by OBS.
        if ((offered.profile ?? 0) !== 0) continue;
        const level = offered['level-idx'];
        const tier = offered.tier;
        if (
          level !== undefined &&
          (typeof level !== 'number' || level < 0 || level > 23)
        )
          continue;
        if (tier !== undefined && tier !== 0 && tier !== 1) continue;
        for (const key of ['profile', 'level-idx', 'tier']) {
          if (typeof offered[key] === 'number')
            selectedParams[key] = offered[key];
        }
      } else {
        for (const key of [
          'minptime',
          'maxptime',
          'useinbandfec',
          'usedtx',
          'stereo',
          'sprop-stereo',
          'cbr',
          'maxplaybackrate',
          'maxaveragebitrate',
          'sprop-maxcapturerate'
        ]) {
          if (typeof offered[key] === 'number')
            selectedParams[key] = offered[key];
        }
      }
      const supported = caps.codecs?.find(
        (c) =>
          c.mimeType.toLowerCase() === mimeType.toLowerCase() &&
          (kind === 'audio'
            ? c.channels === 2
            : mimeType === 'video/AV1'
              ? (c.parameters?.profile ?? 0) === 0 &&
                (typeof c.parameters?.['level-idx'] !== 'number' ||
                  typeof selectedParams['level-idx'] !== 'number' ||
                  c.parameters['level-idx'] >= selectedParams['level-idx']) &&
                (typeof c.parameters?.tier !== 'number' ||
                  c.parameters.tier >=
                    (typeof selectedParams.tier === 'number'
                      ? selectedParams.tier
                      : 0))
              : c.parameters?.['packetization-mode'] === 1 &&
                String(c.parameters?.['profile-level-id'])
                  .slice(0, 4)
                  .toLowerCase() ===
                  String(selectedParams['profile-level-id']).slice(0, 4))
      );
      if (!supported) continue;
      const offeredFeedback = new Set(
        section.flatMap((line) => {
          const prefix = line.startsWith(`a=rtcp-fb:${rawPt} `)
            ? `a=rtcp-fb:${rawPt} `
            : line.startsWith('a=rtcp-fb:* ')
              ? 'a=rtcp-fb:* '
              : '';
          return prefix ? [line.slice(prefix.length).trim()] : [];
        })
      );
      codec = {
        mimeType,
        payloadType,
        clockRate: kind === 'video' ? 90000 : 48000,
        ...(kind === 'audio' ? { channels: 2 } : {}),
        parameters: selectedParams,
        rtcpFeedback: (supported.rtcpFeedback ?? []).filter((fb) =>
          offeredFeedback.has(
            `${fb.type}${fb.parameter ? ` ${fb.parameter}` : ''}`
          )
        )
      };
      break;
    }
    requireSdp(
      codec,
      `Unsupported ${kind} codec: use H.264 packetization-mode 1, AV1 Main or Opus`
    );
    requireSdp(
      !usedPayloads.has(codec.payloadType),
      'Duplicate BUNDLE payload type'
    );
    usedPayloads.add(codec.payloadType);

    const headerExtensions: RtpHeaderExtensionParameters[] = [];
    const extensionLines = section.some((line) => line.startsWith('a=extmap:'))
      ? section
      : session;
    for (const line of extensionLines) {
      const ext = /^a=extmap:(\d+)(?:\/(sendonly|sendrecv))? ([^ ]+)$/.exec(
        line
      );
      if (!ext) continue;
      const id = Number(ext[1]);
      const capability = caps.headerExtensions?.find(
        (c) =>
          c.kind === kind &&
          c.uri === ext[3] &&
          (c.direction === 'recvonly' ||
            c.direction === 'sendrecv' ||
            !c.direction) &&
          !c.preferredEncrypt
      );
      if (!capability || id < 1 || id > 14) continue;
      requireSdp(
        !headerExtensions.some((e) => e.id === id || e.uri === capability.uri),
        'Duplicate RTP extension'
      );
      headerExtensions.push({ id, uri: capability.uri, encrypt: false });
    }
    if (
      !headerExtensions.some((ext) => ext.uri.includes('transport-wide-cc'))
    ) {
      codec.rtcpFeedback = codec.rtcpFeedback?.filter(
        (fb) => fb.type !== 'transport-cc'
      );
    }
    media.push({
      kind,
      mid,
      rsize: section.includes('a=rtcp-rsize'),
      rtpParameters: {
        mid,
        codecs: [codec],
        headerExtensions,
        encodings: [{ ssrc }],
        rtcp: { cname, reducedSize: true }
      }
    });
  }
  requireSdp(usedKinds.has('video') && fingerprint, 'Video track required');
  return {
    media,
    bundle,
    dtlsParameters: { role: 'client', fingerprints: [fingerprint] }
  };
};

const buildNativeAnswer = (
  offer: TNativeOffer,
  ice: IceParameters,
  candidates: IceCandidate[],
  dtls: DtlsParameters
): string => {
  const fp = dtls.fingerprints.find((f) => f.algorithm === 'sha-256');
  requireSdp(fp, 'Server has no SHA-256 DTLS fingerprint');
  requireSdp(candidates.length, 'Server has no ICE candidates');
  const lines = [
    'v=0',
    'o=- 0 0 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    `a=group:BUNDLE ${offer.bundle.join(' ')}`,
    'a=ice-lite'
  ];
  for (const media of offer.media) {
    const codec = media.rtpParameters.codecs[0];
    requireSdp(codec, 'Missing selected codec');
    lines.push(
      `m=${media.kind} 9 UDP/TLS/RTP/SAVPF ${codec.payloadType}`,
      'c=IN IP4 0.0.0.0',
      'a=rtcp:9 IN IP4 0.0.0.0',
      `a=mid:${media.mid}`,
      'a=recvonly',
      'a=rtcp-mux',
      `a=ice-ufrag:${ice.usernameFragment}`,
      `a=ice-pwd:${ice.password}`,
      `a=fingerprint:${fp.algorithm} ${fp.value.toUpperCase()}`,
      'a=setup:passive'
    );
    if (media.rsize) lines.push('a=rtcp-rsize');
    const name = codec.mimeType.split('/')[1];
    lines.push(
      `a=rtpmap:${codec.payloadType} ${name}/${codec.clockRate}${codec.channels ? `/${codec.channels}` : ''}`
    );
    const fmtp = Object.entries(codec.parameters ?? {})
      .map(([key, value]) => `${key}=${value}`)
      .join(';');
    if (fmtp) lines.push(`a=fmtp:${codec.payloadType} ${fmtp}`);
    for (const fb of codec.rtcpFeedback ?? [])
      lines.push(
        `a=rtcp-fb:${codec.payloadType} ${fb.type}${fb.parameter ? ` ${fb.parameter}` : ''}`
      );
    for (const ext of media.rtpParameters.headerExtensions ?? [])
      lines.push(`a=extmap:${ext.id}/recvonly ${ext.uri}`);
    for (const candidate of candidates)
      lines.push(
        `a=candidate:${candidate.foundation} 1 ${candidate.protocol.toUpperCase()} ${candidate.priority} ${candidate.address || candidate.ip} ${candidate.port} typ ${candidate.type}${candidate.tcpType ? ` tcptype ${candidate.tcpType}` : ''}`
      );
    lines.push('a=end-of-candidates');
  }
  return `${lines.join('\r\n')}\r\n`;
};

export { buildNativeAnswer, NativeShareSdpError, parseNativeOffer };
export type { TNativeOffer };
