// Real application/SFU, synthetic media, test-only WebSocket fault injection.
// Output is a private append-only JSONL report, including incomplete runs.
import { readFile, open } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { platform, release, arch } from 'node:os';
import { buildMatrix, validateManifest } from '../interop-0074/matrix.mjs';
import { parsePlan, reconnectModes, summarizeSoak } from './plan.mjs';
import { routeSignaling } from './signaling.mjs';
const here = path => fileURLToPath(new URL(path, import.meta.url));
const card = '[class~="group/screen-share-card"]';
const timeout = 30_000;
const check = value => { if (!value) throw Error('Audit assertion failed'); };
const wait = (page, expression, arg) => page.waitForFunction(expression, arg, { timeout });
const abort = new AbortController();
const cancel = () => abort.abort();
const pause = ms => sleep(Math.max(0, ms), undefined, { signal: abort.signal });
const verified = (state, mode) => !!state && !state.closed && state.mode === mode &&
  state.requests >= 1 && state.requests === state.replies && state.replies === state.validOffers &&
  state.joinRequests >= 1 && state.joinRequests === state.joinReplies &&
  (mode === 'valid' ? state.joinOffers === state.joinRequests && state.joinConfirmations === state.joinReplies : state.joinOffers === 0 && state.joinConfirmations === 0);
async function until(predicate, seconds = 60) {
  const deadline = performance.now() + seconds * 1000;
  while (performance.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await pause(200);
  }
  throw Error('Timed out');
}
async function login(page, address, account, password) {
  await page.goto(address, { waitUntil: 'domcontentloaded', timeout });
  check(new URL(page.url()).origin === address);
  await page.getByTestId('connect-identity-input').fill(account.identity);
  await page.getByTestId('connect-password-input').fill(password);
  const auto = page.getByTestId('connect-auto-login-switch').locator('button[role="switch"]');
  if (await auto.count() === 1) await auto.uncheck();
  check(new URL(page.url()).origin === address);
  await page.getByTestId('connect-button').click();
  await page.getByTestId('server-view').waitFor({ timeout });
}
async function join(page, channel) {
  const connected = page.getByText('Voice connected', { exact: true });
  // select the voice view even if reconnect already restored the voice session.
  await page.getByTestId('channel-item').filter({ has: page.getByText(channel, { exact: true }) }).click({ force: true });
  await connected.waitFor({ timeout });
}
async function share(page) {
  await page.bringToFront();
  await page.getByTitle('Start screen share', { exact: true }).click();
  await page.getByTitle('Stop screen share', { exact: true }).or(page.getByTitle('Stream actions', { exact: true })).waitFor();
}
async function noScreen(page) {
  await wait(page, card => ![...document.querySelectorAll(`${card} audio, ${card} video`)].some(element =>
    element.srcObject instanceof MediaStream && element.srcObject.getTracks().some(track => track.readyState === 'live')), card);
  check(await page.evaluate(async card =>
    await globalThis.interop0074Receiver.absent(`${card} audio`, 'audio') &&
    await globalThis.interop0074Receiver.absent(`${card} video`, 'video'), card));
}
async function noVoice(page, selector) {
  await wait(page, selector => ![...document.querySelectorAll(selector)].some(element =>
    element.srcObject instanceof MediaStream && element.srcObject.getAudioTracks().some(track => track.readyState === 'live')), selector);
  check(await page.evaluate(selector => globalThis.interop0074Receiver.absent(selector, 'audio'), selector));
}
async function audio(page, selector, mode) {
  await page.bringToFront();
  await wait(page, selector => globalThis.interop0074Receiver.ready(selector, 'audio'), selector);
  await wait(page, selector => [...document.querySelectorAll(selector)].some(element =>
    element.srcObject instanceof MediaStream && !element.muted && !element.paused && element.volume > 0), selector);
  const result = await page.evaluate(({ selector, mode }) => globalThis.interop0074Receiver.audio(selector, mode), { selector, mode });
  check(result.result === 'pass');
  return result;
}
async function sample(page, mono) {
  const voice = await audio(page, mono, 'mono');
  const watch = page.getByRole('button', { name: /Watch stream|Resume stream/ }).first();
  const needsWatch = await Promise.race([
    watch.waitFor({ timeout }).then(() => true),
    wait(page, selector => globalThis.interop0074Receiver.ready(selector, 'audio'), `${card} audio`).then(() => false)
  ]);
  if (needsWatch) await watch.click();
  const stereo = await audio(page, `${card} audio`, 'stereo');
  await wait(page, card => [...document.querySelectorAll(`${card} video`)].some(video => video.videoWidth > 0 && !video.paused), card);
  const video = await page.evaluate(card => globalThis.interop0074Receiver.video(`${card} video`), card);
  check(video.result === 'pass');
  return { voice, stereo, video };
}
// Check the exact receiver stream identities throughout the continuous phase.
async function startContinuityMonitor(page, mono) {
  await page.evaluate(({ mono, card }) => {
    const trackFor = (selector, kind) => {
      const tracks = [...document.querySelectorAll(selector)].flatMap(element => element.srcObject instanceof MediaStream
        ? element.srcObject.getTracks().filter(track => track.kind === kind && track.readyState === 'live').map(track => ({ element, track })) : []);
      if (tracks.length !== 1) throw Error('Missing/ambiguous track');
      return tracks[0];
    };
    const targets = [trackFor(mono, 'audio'), trackFor(`${card} audio`, 'audio'), trackFor(`${card} video`, 'video')];
    const state = { checks: 0, failures: 0, maxGapMs: 0, last: performance.now(), timer: null };
    state.timer = setInterval(() => {
      const now = performance.now();
      state.maxGapMs = Math.max(state.maxGapMs, now - state.last);
      state.last = now; state.checks++;
      if (document.hidden || targets.some(({ element, track }) => !element.isConnected || element.paused ||
          !(element.srcObject instanceof MediaStream) || !element.srcObject.getTracks().includes(track) || track.readyState !== 'live' ||
          (track.kind === 'audio' && (element.muted || element.volume <= 0)))) state.failures++;
    }, 1000);
    globalThis.stability0075Monitor = state;
  }, { mono, card });
}
async function continuity(page, stop = false) {
  return page.evaluate(stop => {
    const state = globalThis.stability0075Monitor;
    if (!state) throw Error('Continuity monitor missing');
    if (stop) clearInterval(state.timer);
    return { checks: state.checks, failures: state.failures, maxGapMs: Math.max(state.maxGapMs, performance.now() - state.last) };
  }, stop);
}
async function main() {
  const [manifestPath, outputPath, minutes, cycles, interval, caseId = 'vibekord:vibekord:chromium:vibekord:chromium', ...extra] = process.argv.slice(2);
  if (!manifestPath || !outputPath || extra.length) throw Error('Invalid arguments');
  const plan = parsePlan(minutes, cycles, interval);
  const row = buildMatrix().find(row => row.id === caseId && row.server === 'vibekord' && row.sender === 'vibekord');
  check(row);
  const manifest = validateManifest(JSON.parse(await readFile(manifestPath, 'utf8')));
  const server = manifest.servers[row.server];
  const passwords = server.accounts.map(account => process.env[account.passwordEnv]);
  check(passwords.every(Boolean));
  const engines = await import('@playwright/test');
  const file = await open(outputPath, 'wx', 0o600);
  const emit = record => file.appendFile(JSON.stringify(record) + '\n');
  const launched = [];
  const result = { status: 'fail', continuousSeconds: 0, samples: 0, maxSampleGapSeconds: 0, completedCycles: 0, reconnects: [], cleanup: false };
  let phase = 'setup';
  process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
  try {
    await emit({ type: 'plan', version: 1, method: 'synthetic-media-real-sfu-signaling-close', caseId, plan,
      revisions: { server: server.revision, sender: manifest.clients[row.sender].revision, receiver: manifest.clients[row.receiver].revision },
      revisionSource: 'operator-supplied', os: { platform: platform(), release: release(), arch: arch() } });
    async function peer(product, engine, index) {
      const browser = await engines[engine].launch(engine === 'chromium'
        ? { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }
        : { firefoxUserPrefs: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true, 'media.autoplay.default': 0 } });
      launched.push(browser);
      await emit({ type: 'browser', peer: index, engine, version: browser.version() });
      const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 900 } });
      const page = await context.newPage(); page.setDefaultTimeout(timeout);
      const address = manifest.clients[product].origins[row.server];
      await page.route('**/*', route => route.request().isNavigationRequest() && new URL(route.request().url()).origin !== address ? route.abort() : route.continue());
      await page.addInitScript(() => {
        localStorage.setItem('sharkord-language', 'en');
        localStorage.setItem('sharkord-devices-settings', JSON.stringify({ noiseSuppression: 'none', echoCancellation: false, autoGainControl: false, noiseGateEnabled: false, shareSystemAudio: true, screenCodec: 'video/VP8', screenResolution: '720p', screenFramerate: 15, screenBitrate: 2000 }));
      });
      await page.addInitScript({ path: here('../interop-0074/capture.js') });
      if (index === 1) {
        await page.addInitScript({ path: here('../../scripts/opus-audit/measure.js') });
        await page.addInitScript({ path: here('../interop-0074/receiver.js') });
      }
      const signaling = index === 0 ? await routeSignaling(page, address) : null;
      await login(page, address, server.accounts[index], passwords[index]);
      return { page, signaling };
    }
    phase = 'login';
    const { page: sender, signaling } = await peer(row.sender, row.sendBrowser, 0);
    const { page: receiver } = await peer(row.receiver, row.receiveBrowser, 1);
    const mono = `audio[data-user-id="${server.accounts[0].id}"]`;
    await until(() => verified(signaling.current(), 'valid'));
    const initialSocket = signaling.current().ordinal;
    phase = 'voice-and-stream';
    await join(sender, server.channel); await join(receiver, server.channel);
    const mute = receiver.getByTitle(/^Mute microphone/);
    if (await mute.isVisible()) await mute.click();
    await receiver.getByTitle(/^Unmute microphone/).waitFor();
    await share(sender);
    await emit({ type: 'initial-sample', ...await sample(receiver, mono) });
    await startContinuityMonitor(receiver, mono);
    phase = 'continuous';
    const start = performance.now(); let last = start;
    const count = Math.ceil(plan.minutes * 60 / plan.sampleSeconds);
    for (let i = 1; i <= count; i++) {
      await pause(start + Math.min(plan.minutes * 60, i * plan.sampleSeconds) * 1000 - performance.now());
      const at = performance.now();
      result.maxSampleGapSeconds = Math.max(result.maxSampleGapSeconds, (at - last) / 1000); last = at;
      check(verified(signaling.current(), 'valid') && signaling.current().ordinal === initialSocket);
      const media = await sample(receiver, mono);
      const monitor = await continuity(receiver);
      check(monitor.failures === 0 && monitor.maxGapMs <= 5000 && monitor.checks > 0);
      result.samples++;
      result.continuousSeconds = (performance.now() - start) / 1000;
      await emit({ type: 'sample', number: i, elapsedSeconds: result.continuousSeconds, monitor, ...media });
    }
    const finalMonitor = await continuity(receiver, true);
    check(finalMonitor.failures === 0 && finalMonitor.maxGapMs <= 5000);
    for (let i = 0; i < plan.cycles; i++) {
      phase = 'reconnect-signaling';
      const mode = reconnectModes[i % reconnectModes.length];
      const cycle = { mode, pass: false, newSocket: false, offerVerified: false };
      result.reconnects.push(cycle);
      // Every cycle begins with an active screen share, including after the previous reconnect.
      const previous = await signaling.disconnect(mode);
      const state = await until(() => {
        const current = signaling.current();
        return current && current.ordinal > previous && verified(current, mode) ? current : null;
      });
      cycle.newSocket = true; cycle.offerVerified = true;
      await emit({ type: 'reconnect-signaling', cycle: i + 1, ...state });
      await sender.getByTestId('server-view').waitFor();
      // A stale screen must not keep playing after the old transport closes.
      phase = 'reconnect-screen-teardown';
      await noScreen(receiver);
      // Automatic voice recovery is allowed; if the app leaves voice, rejoin explicitly.
      phase = 'reconnect-voice';
      await join(sender, server.channel);
      await audio(receiver, mono, 'mono');
      phase = 'reconnect-share';
      await share(sender);
      await emit({ type: 'reconnect-media', cycle: i + 1, ...await sample(receiver, mono) });
      check(verified(signaling.current(), mode) && signaling.current().ordinal === state.ordinal);
      cycle.pass = true; result.completedCycles++;
    }
    phase = 'cleanup-media';
    await sender.bringToFront();
    const streamActions = sender.getByTitle('Stream actions', { exact: true });
    if (await streamActions.isVisible()) {
      await streamActions.click();
      await sender.getByRole('button', { name: 'Stop stream' }).click();
    } else {
      await sender.getByTitle('Stop screen share', { exact: true }).click();
    }
    await noScreen(receiver);
    await audio(receiver, mono, 'mono');
    await sender.locator('button[aria-label="Disconnect"]').click();
    await noVoice(receiver, mono);
    await receiver.locator('button[aria-label="Disconnect"]').click();
    await receiver.getByText('Voice connected', { exact: true }).waitFor({ state: 'hidden' });
    result.status = 'pass';
  } catch {
    result.failedStage = phase;
    // Never persist raw Playwright errors: they can include test credentials or SDP.
  } finally {
    const closed = await Promise.allSettled(launched.map(browser => browser.close()));
    result.cleanup = result.status === 'pass' && closed.length === 2 && closed.every(row => row.status === 'fulfilled');
    const summary = summarizeSoak(plan, result);
    try { await emit({ type: 'summary', ...result, summary }); } finally { await file.close(); }
    process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel);
    if (!summary.passed) process.exitCode = 1;
  }
}
main().catch(() => { process.stderr.write('Stability setup/report failed. Check manifest, test passwords, browser installation and output path.\n'); process.exitCode = 2; });
