const audit = globalThis.vibekordOpusAudit;
const $ = id => document.getElementById(id);
let context, sender, receiver, source, destination, track, result, busy = false;
let sessionMode, stereoRequested, modeKind;
const show = value => { $('output').textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2); };
function download(name, blob) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function reset() {
  sender?.close(); receiver?.close(); source?.disconnect();
  destination?.stream.getTracks().forEach(t => t.stop());
  if (context && context.state !== 'closed') await context.close();
  context = sender = receiver = source = destination = track = undefined;
  $('sdp').value = '';
}
async function init(kind) {
  await reset(); result = undefined; sessionMode = $('mode').value;
  stereoRequested = $('stereo').checked; modeKind = kind;
  context = new AudioContext(); await context.resume();
  if (context.state !== 'running') throw Error('AudioContext suspended');
}
function peer() { return new RTCPeerConnection({ iceServers: [] }); }
async function setupSender() {
  sender = peer();
  const buffer = await context.decodeAudioData(audit.makeWav(sessionMode, 20));
  source = context.createBufferSource(); source.buffer = buffer; source.loop = true;
  destination = context.createMediaStreamDestination();
  destination.channelCount = sessionMode === 'mono' ? 1 : 2;
  destination.channelCountMode = 'explicit';
  source.connect(destination); source.start();
  sender.addTrack(destination.stream.getAudioTracks()[0], destination.stream);
  return sender.createOffer();
}
function setupReceiver() {
  receiver = peer(); receiver.ontrack = event => { if (event.track.kind === 'audio') track = event.track; };
}
async function gather(pc, description) {
  await pc.setLocalDescription(description);
  if (pc.iceGatheringState !== 'complete') await new Promise((resolve, reject) => {
    const finish = error => { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', check); error ? reject(error) : resolve(); };
    const check = () => { if (pc.iceGatheringState === 'complete') finish(); };
    const timer = setTimeout(() => finish(Error('ICE gathering timed out')), 10000);
    pc.addEventListener('icegatheringstatechange', check); check();
  });
  return pc.localDescription.sdp;
}
async function answerOffer(sdp) {
  await receiver.setRemoteDescription({ type: 'offer', sdp });
  const answer = await receiver.createAnswer();
  if (stereoRequested) answer.sdp = audit.requestStereo(answer.sdp);
  return gather(receiver, answer);
}
async function waitConnected(pc) {
  const deadline = performance.now() + 15000;
  while (pc.connectionState !== 'connected') {
    if (['failed', 'closed'].includes(pc.connectionState) || performance.now() >= deadline) throw Error('Peer connection failed or timed out');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}
async function measure() {
  if (!receiver) throw Error('Create a receiver first');
  await waitConnected(receiver);
  if (!track) throw Error('No decoded audio track');
  // Chromium needs an active media element to deliver this remote track to Web Audio.
  const playback = document.createElement('audio');
  playback.muted = true;
  playback.srcObject = new MediaStream([track]);
  document.body.append(playback);
  let analysis;
  try {
    await playback.play();
    analysis = await audit.measureDecodedTrack(track, sessionMode, context);
  } finally {
    playback.srcObject = null;
    playback.remove();
  }
  const report = await receiver.getStats();
  const inbound = [...report.values()].filter(s => s.type === 'inbound-rtp' && (s.kind ?? s.mediaType) === 'audio');
  const codecs = inbound.map(s => {
    const c = report.get(s.codecId);
    return { mimeType: c?.mimeType ?? null, clockRate: c?.clockRate ?? null, channels: c?.channels ?? null,
      fmtp: c?.sdpFmtpLine ?? null, packetsReceived: s.packetsReceived ?? null };
  });
  const opusConfirmed = codecs.length === 1 && codecs[0].mimeType?.toLowerCase() === 'audio/opus' && codecs[0].packetsReceived > 0;
  result = { version: 1, measuredAt: new Date().toISOString(), browser: navigator.userAgent, mode: sessionMode, topology: modeKind,
    stereoRequested, offer: audit.opusSdp(receiver.remoteDescription.sdp), answer: audit.opusSdp(receiver.localDescription.sdp),
    inbound: codecs, analysis, result: opusConfirmed ? analysis.result : 'inconclusive' };
  show(result);
}
function action(id, run) {
  $(id).onclick = async () => {
    if (busy) return; busy = true;
    for (const button of document.querySelectorAll('button')) button.disabled = true;
    try { await run(); } catch (error) { result = undefined; show(String(error)); await reset(); }
    finally { busy = false; for (const button of document.querySelectorAll('button')) button.disabled = false; }
  };
}
action('loop', async () => {
  await init('same-browser'); show('Negotiating and measuring…');
  const offer = await gatherAfterOffer(); setupReceiver();
  const answer = await answerOffer(offer); await sender.setRemoteDescription({ type: 'answer', sdp: answer });
  await measure(); await reset();
});
async function gatherAfterOffer() { const offer = await setupSender(); return gather(sender, offer); }
action('offer', async () => { await init('cross-browser'); $('sdp').value = await gatherAfterOffer(); show('Copy offer to receiver'); });
action('answer', async () => { const offer = $('sdp').value; await init('cross-browser'); setupReceiver(); $('sdp').value = await answerOffer(offer); show('Copy answer to sender'); });
action('accept', async () => { if (!sender) throw Error('Create sender offer first'); await sender.setRemoteDescription({ type: 'answer', sdp: $('sdp').value }); $('sdp').value = ''; show('Sender connected or connecting. Measure on receiver.'); });
action('measure', measure);
action('stop', async () => { await reset(); show('Stopped'); });
$('wav').onclick = () => download(`vibekord-${$('mode').value}.wav`, new Blob([audit.makeWav($('mode').value)], { type: 'audio/wav' }));
$('export').onclick = () => { if (result) download('vibekord-opus-audit.json', new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' })); };
addEventListener('pagehide', () => { void reset(); });
