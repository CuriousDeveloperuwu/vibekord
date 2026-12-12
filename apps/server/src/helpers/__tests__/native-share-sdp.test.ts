import { describe, expect, test } from 'bun:test';
import type { RtpCapabilities } from 'mediasoup/types';
import {
  buildNativeAnswer,
  NativeShareSdpError,
  parseNativeOffer
} from '../native-share-sdp';

const fingerprint = Array.from({ length: 32 }, () => 'AB').join(':');
const caps: RtpCapabilities = {
  codecs: [
    {
      kind: 'video',
      mimeType: 'video/H264',
      preferredPayloadType: 100,
      clockRate: 90000,
      parameters: { 'profile-level-id': '42e01f', 'packetization-mode': 1 },
      rtcpFeedback: [
        { type: 'nack', parameter: 'pli' },
        { type: 'transport-cc' }
      ]
    },
    {
      kind: 'video',
      mimeType: 'video/H264',
      preferredPayloadType: 101,
      clockRate: 90000,
      parameters: { 'profile-level-id': '640c32', 'packetization-mode': 1 }
    },
    {
      kind: 'audio',
      mimeType: 'audio/opus',
      preferredPayloadType: 102,
      clockRate: 48000,
      channels: 2
    }
  ],
  headerExtensions: [
    {
      kind: 'video',
      uri: 'urn:ietf:params:rtp-hdrext:sdes:mid',
      preferredId: 1,
      direction: 'sendrecv'
    }
  ]
};

// A small representative libdatachannel-style offer; no private capture data.
const offer =
  [
    'v=0',
    'o=- 123 0 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0 1',
    `a=fingerprint:sha-256 ${fingerprint}`,
    'a=ice-ufrag:abcd',
    'a=ice-pwd:abcdefghijklmnopqrstuvwx',
    'a=setup:actpass',
    'm=audio 9 UDP/TLS/RTP/SAVPF 111',
    'c=IN IP4 0.0.0.0',
    'a=mid:0',
    'a=sendonly',
    'a=rtcp-mux',
    'a=rtpmap:111 opus/48000/2',
    'a=fmtp:111 minptime=10;useinbandfec=1',
    'a=ssrc:12345 cname:obs',
    'm=video 9 UDP/TLS/RTP/SAVPF 96',
    'c=IN IP4 0.0.0.0',
    'a=mid:1',
    'a=sendonly',
    'a=rtcp-mux',
    'a=rtcp-rsize',
    'a=rtpmap:96 H264/90000',
    'a=fmtp:96 profile-level-id=42e01f;packetization-mode=1;level-asymmetry-allowed=1',
    'a=rtcp-fb:96 nack pli',
    'a=rtcp-fb:96 transport-cc',
    'a=extmap:1 urn:ietf:params:rtp-hdrext:sdes:mid',
    'a=ssrc:12346 cname:obs'
  ].join('\r\n') + '\r\n';

const ice = {
  usernameFragment: 'server',
  password: 'abcdefghijklmnopqrstuvwxyz',
  iceLite: true
};
const dtls = {
  fingerprints: [
    { algorithm: 'sha-256' as const, value: fingerprint.toLowerCase() }
  ]
};
const candidates = [
  {
    foundation: '1',
    priority: 1234,
    ip: '127.0.0.1',
    address: '127.0.0.1',
    protocol: 'udp' as const,
    port: 40200,
    type: 'host' as const
  }
];

describe('native OBS WHIP SDP', () => {
  test('normalizes remote fingerprints to the uppercase form used by mediasoup', () => {
    for (const value of [
      fingerprint,
      fingerprint.toLowerCase(),
      fingerprint.replace(/AB/g, 'aB')
    ]) {
      const parsed = parseNativeOffer(offer.replace(fingerprint, value), caps);
      expect(parsed.dtlsParameters.fingerprints).toEqual([
        { algorithm: 'sha-256', value: fingerprint }
      ]);
    }
  });

  test('accepts equivalent BUNDLE fingerprints regardless of case', () => {
    const mixed = offer.replace(
      'a=mid:1',
      `a=mid:1\r\na=fingerprint:sha-256 ${fingerprint.toLowerCase()}`
    );
    expect(
      parseNativeOffer(mixed, caps).dtlsParameters.fingerprints[0]?.value
    ).toBe(fingerprint);
  });

  test('still rejects different BUNDLE certificate fingerprints', () => {
    const different = fingerprint.replace(/^AB/, 'CD');
    const mismatched = offer.replace(
      'a=mid:1',
      `a=mid:1\r\na=fingerprint:sha-256 ${different}`
    );
    expect(() => parseNativeOffer(mismatched, caps)).toThrow(
      'BUNDLE fingerprints differ'
    );
  });

  test('accepts BUNDLE together with libdatachannel LS groups', () => {
    const group = 'a=group:BUNDLE 0 1';
    for (const replacement of [
      `${group}\r\na=group:LS 0 1`,
      `a=group:LS 0 1\r\n${group}`,
      `${group}\r\na=group:LS 0 1\r\na=group:OTHER 0 1`
    ]) {
      const parsed = parseNativeOffer(offer.replace(group, replacement), caps);
      expect(parsed.bundle).toEqual(['0', '1']);
      expect(parsed.media.map((m) => m.kind)).toEqual(['audio', 'video']);
    }
  });

  test('still rejects duplicate or missing BUNDLE groups', () => {
    const group = 'a=group:BUNDLE 0 1';
    expect(() =>
      parseNativeOffer(offer.replace(group, `${group}\r\n${group}`), caps)
    ).toThrow('Repeated group');
    expect(() =>
      parseNativeOffer(offer.replace(group, 'a=group:LS 0 1'), caps)
    ).toThrow('BUNDLE is required');
  });

  test('keeps OBS payload types, SSRCs and actual H264 profile', () => {
    const parsed = parseNativeOffer(offer, caps);
    expect(parsed.media.map((m) => m.kind)).toEqual(['audio', 'video']);
    const video = parsed.media[1]!;
    expect(video.rtpParameters.encodings).toEqual([{ ssrc: 12346 }]);
    expect(video.rtpParameters.codecs[0]?.payloadType).toBe(96);
    expect(
      video.rtpParameters.codecs[0]?.parameters?.['profile-level-id']
    ).toBe('42e01f');
    expect(video.rtpParameters.codecs[0]?.rtcpFeedback).toEqual([
      { type: 'nack', parameter: 'pli' }
    ]);
    expect(parsed.dtlsParameters.role).toBe('client');
  });
  test('keeps constrained high as a string when it is offered and supported', () => {
    const parsed = parseNativeOffer(offer.replace('42e01f', '640c32'), caps);
    expect(
      parsed.media[1]?.rtpParameters.codecs[0]?.parameters?.['profile-level-id']
    ).toBe('640c32');
  });
  test('builds a bundled ICE-lite receive-only answer with no outgoing SSRC', () => {
    const answer = buildNativeAnswer(
      parseNativeOffer(offer, caps),
      ice,
      candidates,
      dtls
    );
    expect(answer).toContain('a=group:BUNDLE 0 1\r\n');
    expect(answer).toContain('a=ice-lite\r\n');
    expect(answer).toContain('a=setup:passive\r\n');
    expect(answer).toContain('m=video 9 UDP/TLS/RTP/SAVPF 96\r\n');
    expect(answer).toContain(
      'a=candidate:1 1 UDP 1234 127.0.0.1 40200 typ host\r\n'
    );
    expect(answer.match(/a=recvonly/g)?.length).toBe(2);
    expect(answer.includes('a=ssrc:')).toBe(false);
  });
  test('rejects simulcast and multiple SSRCs', () => {
    expect(() =>
      parseNativeOffer(offer + 'a=simulcast:send low;high\r\n', caps)
    ).toThrow(NativeShareSdpError);
    expect(() =>
      parseNativeOffer(offer + 'a=ssrc:12347 cname:obs\r\n', caps)
    ).toThrow(NativeShareSdpError);
  });
  test('rejects unsupported codecs or profiles rather than inventing capabilities', () => {
    expect(() =>
      parseNativeOffer(offer.replace('H264/90000', 'H265/90000'), caps)
    ).toThrow(NativeShareSdpError);
    expect(() =>
      parseNativeOffer(offer.replace('42e01f', '640032'), caps)
    ).toThrow(NativeShareSdpError);
    expect(() =>
      parseNativeOffer(
        offer.replace('packetization-mode=1', 'packetization-mode=0'),
        caps
      )
    ).toThrow(NativeShareSdpError);
  });
  test('rejects cross-media SSRC collisions and missing BUNDLE', () => {
    expect(() =>
      parseNativeOffer(offer.replace('12346', '12345'), caps)
    ).toThrow(NativeShareSdpError);
    expect(() =>
      parseNativeOffer(offer.replace('a=group:BUNDLE 0 1\r\n', ''), caps)
    ).toThrow(NativeShareSdpError);
  });
  test('rejects missing fingerprints and unsupported DTLS roles', () => {
    expect(() =>
      parseNativeOffer(
        offer.replace(`a=fingerprint:sha-256 ${fingerprint}\r\n`, ''),
        caps
      )
    ).toThrow(NativeShareSdpError);
    expect(() =>
      parseNativeOffer(
        offer.replace('a=setup:actpass', 'a=setup:passive'),
        caps
      )
    ).toThrow(NativeShareSdpError);
  });
});
