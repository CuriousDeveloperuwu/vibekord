import { describe, expect, test } from 'bun:test';
import type { RtpCapabilities } from 'mediasoup/types';
import {
  buildNativeAnswer,
  NativeShareSdpError,
  parseNativeOffer
} from '../native-share-sdp';

const fingerprint = Array.from({ length: 32 }, () => 'AB').join(':');
const offer = [
  'v=0',
  'o=- 123 0 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  `a=fingerprint:sha-256 ${fingerprint}`,
  'a=ice-ufrag:abcd',
  'a=ice-pwd:abcdefghijklmnopqrstuvwx',
  'a=setup:actpass',
  'm=video 9 UDP/TLS/RTP/SAVPF 96',
  'c=IN IP4 0.0.0.0',
  'a=mid:0',
  'a=sendonly',
  'a=rtcp-mux',
  'a=rtpmap:96 AV1/90000',
  'a=fmtp:96 profile=0;level-idx=8;tier=0',
  'a=rtcp-fb:96 nack pli',
  'a=ssrc:12345 cname:obs',
  ''
].join('\r\n');
const caps: RtpCapabilities = {
  codecs: [
    {
      kind: 'video',
      mimeType: 'video/AV1',
      preferredPayloadType: 98,
      clockRate: 90000,
      parameters: { profile: 0 },
      rtcpFeedback: [{ type: 'nack', parameter: 'pli' }]
    }
  ]
};

describe('native WHIP AV1', () => {
  test('preserves Main profile and offered payload type', () => {
    const parsed = parseNativeOffer(offer, caps);
    expect(parsed.media[0]?.rtpParameters.codecs[0]).toMatchObject({
      mimeType: 'video/AV1',
      payloadType: 96,
      clockRate: 90000,
      parameters: { profile: 0, 'level-idx': 8, tier: 0 },
      rtcpFeedback: [{ type: 'nack', parameter: 'pli' }]
    });
    const answer = buildNativeAnswer(
      parsed,
      {
        usernameFragment: 'server',
        password: 'abcdefghijklmnopqrstuvwxyz',
        iceLite: true
      },
      [
        {
          foundation: '1',
          priority: 1234,
          ip: '127.0.0.1',
          address: '127.0.0.1',
          protocol: 'udp',
          port: 40200,
          type: 'host'
        }
      ],
      { fingerprints: [{ algorithm: 'sha-256', value: fingerprint }] }
    );
    expect(answer).toContain('a=rtpmap:96 AV1/90000\r\n');
  });
  test('accepts a Main profile offer without fmtp', () => {
    expect(
      parseNativeOffer(
        offer.replace('a=fmtp:96 profile=0;level-idx=8;tier=0\r\n', ''),
        caps
      ).media[0]?.rtpParameters.codecs[0]?.mimeType
    ).toBe('video/AV1');
  });
  test('rejects unsupported codecs or invalid parameters', () => {
    expect(() => parseNativeOffer(offer, { codecs: [] })).toThrow(
      NativeShareSdpError
    );
    for (const replacement of [
      'profile=1;level-idx=8;tier=0',
      'profile=0;level-idx=24;tier=0',
      'profile=0;level-idx=8;tier=2'
    ]) {
      expect(() =>
        parseNativeOffer(
          offer.replace('profile=0;level-idx=8;tier=0', replacement),
          caps
        )
      ).toThrow(NativeShareSdpError);
    }
  });
});
