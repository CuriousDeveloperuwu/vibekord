import { test } from 'node:test';
import assert from 'node:assert/strict';
import './measure.js';
const { opusSdp, requestStereo, classify, makeWav } = globalThis.vibekordOpusAudit;
const samples = s => Array.from({ length: 10 }, () => s);
const sdp = 'v=0\r\na=ice-pwd:secret\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;stereo=0;useinbandfec=1\r\nm=video 9 UDP/TLS/RTP/SAVPF 111\r\na=fmtp:111 profile-id=0\r\n';
test('SDP report contains only audio Opus parameters, never transport metadata', () => {
  assert.deepEqual(opusSdp(sdp), [{ payloadType:111, clockRate:48000, channels:2, fmtp:'minptime=10;stereo=0;useinbandfec=1' }]);
  assert.ok(!JSON.stringify(opusSdp(sdp)).includes('secret'));
});
test('stereo experiment replaces receiver preference and keeps other fields and media sections', () => {
  const out = requestStereo(sdp);
  assert.equal(opusSdp(out)[0].fmtp, 'minptime=10;useinbandfec=1;stereo=1');
  assert.ok(out.endsWith('m=video 9 UDP/TLS/RTP/SAVPF 111\r\na=fmtp:111 profile-id=0\r\n'));
  assert.equal(requestStereo(out), out);
});
test('missing FMTP is added only to Opus audio', () => {
  const input = 'm=audio 9 UDP/TLS/RTP/SAVPF 111\na=rtpmap:111 opus/48000/2\n';
  assert.equal(opusSdp(requestStereo(input))[0].fmtp, 'stereo=1');
});
test('distinct channels and duplicated mono pass only their corresponding fixtures', () => {
  const stereo = samples([-20,-70,-70,-21]);
  const mono = samples([-20,-70,-21,-70]);
  assert.equal(classify(stereo, 'stereo').result, 'pass');
  assert.equal(classify(stereo, 'mono').result, 'fail');
  assert.equal(classify(mono, 'mono').result, 'pass');
  assert.equal(classify(mono, 'stereo').result, 'fail');
});
test('fold-down, swapped channels, silence and one-sided mono fail', () => {
  for (const s of [[-20,-20,-20,-20],[-70,-20,-20,-70],[-120,-120,-120,-120]])
    assert.equal(classify(samples(s), 'stereo').result, 'fail');
  assert.equal(classify(samples([-20,-70,-120,-120]), 'mono').result, 'fail');
});
test('missing or nonfinite samples are inconclusive; transient failures cannot dominate', () => {
  assert.equal(classify([], 'stereo').result, 'inconclusive');
  assert.equal(classify(samples([-20,NaN,-70,-20]), 'stereo').result, 'inconclusive');
  const healthy = samples([-20,-70,-70,-20]);
  healthy[0] = [-120,-120,-120,-120];
  assert.equal(classify(healthy, 'stereo').result, 'pass');
  healthy[1] = healthy[0];
  assert.equal(classify(healthy, 'stereo').result, 'fail');
});
test('WAV has deterministic PCM header and separate frequencies', () => {
  for (const mode of ['mono','stereo']) {
    const channels = mode === 'mono' ? 1 : 2;
    const bytes = makeWav(mode,1), view = new DataView(bytes);
    assert.equal(view.getUint16(22,true),channels);
    assert.equal(view.getUint32(24,true),48000);
    assert.equal(view.getUint32(40,true),48000*channels*2);
    assert.equal(bytes.byteLength,44+48000*channels*2);
    if(channels===2) {
      const at = 44+504*4;
      assert.ok(Math.abs(view.getInt16(at,true)) > 8000);
      assert.ok(Math.abs(view.getInt16(at+2,true)) < 2);
    }
  }
});
