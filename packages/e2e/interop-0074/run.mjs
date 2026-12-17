// Run only against disposable loopback test servers. No trace, video recording,
// raw console/error strings, cookies, credentials, raw SDP or URLs in output.
import { readFile, open } from 'node:fs/promises';
import { platform, release, arch } from 'node:os';
import { fileURLToPath } from 'node:url';
import { buildMatrix, validateManifest, summarize } from './matrix.mjs';

const here = path => fileURLToPath(new URL(path, import.meta.url));
const timeout = 30_000;
const card = '[class~="group/screen-share-card"]';
const assert = (condition) => { if (!condition) throw Error('Assertion failed'); };
const wait = (page, expression, arg) => page.waitForFunction(expression, arg, { timeout });

async function login(page, address, account, password) {
  await page.goto(address, { waitUntil: 'domcontentloaded', timeout });
  assert(new URL(page.url()).origin === address);
  await page.getByTestId('connect-identity-input').fill(account.identity, { timeout });
  await page.getByTestId('connect-password-input').fill(password, { timeout });
  const auto = page.getByTestId('connect-auto-login-switch').locator('button[role="switch"]');
  if (await auto.count() === 1) await auto.uncheck({ timeout });
  // Avoid entering credentials into an unexpected origin after a redirect.
  assert(new URL(page.url()).origin === address);
  await page.getByTestId('connect-button').click({ timeout });
  await page.getByTestId('server-view').waitFor({ timeout });
  assert(new URL(page.url()).origin === address);
}
async function join(page, channel) {
  // dnd-kit disables dragging for non-admin peers while channel selection still works.
  await page.getByTestId('channel-item').filter({ has: page.getByText(channel, { exact: true }) }).click({ timeout, force: true });
  await page.getByText('Voice connected', { exact: true }).waitFor({ timeout });
}
async function measure(page, selector, mode) {
  await page.bringToFront();
  await wait(page, selector => globalThis.interop0074Receiver.ready(selector, 'audio'), selector);
  // Playback may become active just after srcObject is attached.
  await wait(page, selector => [...document.querySelectorAll(selector)].some(element =>
    element.srcObject instanceof MediaStream && element.srcObject.getAudioTracks().some(track => track.readyState === 'live') &&
    !element.muted && !element.paused && element.volume > 0), selector);
  return page.evaluate(({ selector, mode }) => globalThis.interop0074Receiver.audio(selector, mode), { selector, mode });
}
async function openShare(page) {
  await page.bringToFront();
  await page.getByTitle('Start screen share', { exact: true }).click({ timeout });
}
async function waitNoScreen(page) {
  await wait(page, card => ![...document.querySelectorAll(`${card} audio, ${card} video`)].some(element =>
    element.srcObject instanceof MediaStream && element.srcObject.getTracks().some(track => track.readyState === 'live')), card);
  assert(await page.evaluate(async card =>
    await globalThis.interop0074Receiver.absent(`${card} audio`, 'audio') &&
    await globalThis.interop0074Receiver.absent(`${card} video`, 'video'), card));
}
async function runCase(row, manifest, engines, passwords) {
  const output = { id: row.id, status: 'fail', stages: [], browserVersions: {}, audio: {}, video: null, failedStage: 'launch' };
  const launched = [];
  const stage = name => { output.failedStage = name; };
  const done = name => output.stages.push(name);
  try {
    async function peer(product, engine) {
      const browser = await engines[engine].launch(engine === 'chromium'
        ? { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }
        : { firefoxUserPrefs: { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true, 'media.autoplay.default': 0 } });
      launched.push(browser);
      output.browserVersions[engine] = browser.version();
      const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      page.setDefaultTimeout(timeout);
      // Restrict navigations to the intended loopback origin (including frames).
      const address = manifest.clients[product].origins[row.server];
      await page.route('**/*', route => {
        const request = route.request();
        if (request.isNavigationRequest() && new URL(request.url()).origin !== address) return route.abort();
        return route.continue();
      });
      await page.addInitScript(() => {
        localStorage.setItem('sharkord-language', 'en');
        localStorage.setItem('sharkord-devices-settings', JSON.stringify({
          noiseSuppression: 'none', echoCancellation: false, autoGainControl: false,
          noiseGateEnabled: false, shareSystemAudio: true, screenCodec: 'video/VP8',
          screenResolution: '720p', screenFramerate: 15, screenBitrate: 2000
        }));
      });
      await page.addInitScript({ path: here('./capture.js') });
      return { page, address };
    }
    const sender = await peer(row.sender, row.sendBrowser);
    const receiver = await peer(row.receiver, row.receiveBrowser);
    const server = manifest.servers[row.server];
    const [a, b] = server.accounts;
    const mono = `audio[data-user-id="${a.id}"]`;
    // install test probes before navigation so the page's CSP stays in force
    await receiver.page.addInitScript({ path: here('../../scripts/opus-audit/measure.js') });
    await receiver.page.addInitScript({ path: here('./receiver.js') });
    stage('login');
    await login(sender.page, sender.address, a, passwords[a.passwordEnv]);
    await login(receiver.page, receiver.address, b, passwords[b.passwordEnv]);
    done('login');
    stage('voice');
    // Receiver's synthetic mic is muted before joining; no acoustic feedback.
    const mute = receiver.page.getByTitle(/^Mute microphone/);
    if (await mute.isVisible()) await mute.click();
    await join(sender.page, server.channel);
    await join(receiver.page, server.channel);
    if (await mute.isVisible()) await mute.click();
    await receiver.page.getByTitle(/^Unmute microphone/).waitFor({ timeout });
    done('voice');
    stage('mono');
    output.audio.mono = await measure(receiver.page, mono, 'mono');
    assert(output.audio.mono.result === 'pass');
    done('mono');
    stage('display-denied');
    await sender.page.evaluate(() => { globalThis.interop0074Capture.deny = true; });
    await openShare(sender.page);
    await wait(sender.page, () => globalThis.interop0074Capture.denied === 1);
    await sender.page.getByTitle('Start screen share', { exact: true }).waitFor({ timeout });
    assert(await sender.page.evaluate(() => globalThis.interop0074Capture.produced === 0));
    await waitNoScreen(receiver.page);
    done('display-denied');
    stage('stereo');
    await sender.page.evaluate(() => { globalThis.interop0074Capture.deny = false; });
    await openShare(sender.page);
    await wait(sender.page, () => globalThis.interop0074Capture.produced === 1);
    await sender.page.getByTitle('Stop screen share', { exact: true }).or(sender.page.getByTitle('Stream actions', { exact: true })).waitFor({ timeout });
    const watch = receiver.page.getByRole('button', { name: /Watch stream|Resume stream/ }).first();
    const needsWatch = await Promise.race([
      watch.waitFor({ timeout }).then(() => true),
      wait(receiver.page, selector => globalThis.interop0074Receiver.ready(selector, 'audio'), `${card} audio`).then(() => false)
    ]);
    if (needsWatch) await watch.click({ timeout });
    output.audio.stereo = await measure(receiver.page, `${card} audio`, 'stereo');
    assert(output.audio.stereo.result === 'pass');
    done('stereo');
    stage('video');
    await wait(receiver.page, card => [...document.querySelectorAll(`${card} video`)].some(video => video.videoWidth > 0 && !video.paused), card);
    output.video = await receiver.page.evaluate(card => globalThis.interop0074Receiver.video(`${card} video`), card);
    assert(output.video.result === 'pass');
    done('video');
    stage('screen-stop');
    const streamActions = sender.page.getByTitle('Stream actions', { exact: true });
    if (await streamActions.isVisible()) {
      await streamActions.click();
      await sender.page.getByRole('button', { name: 'Stop stream' }).click();
    } else {
      await sender.page.getByTitle('Stop screen share', { exact: true }).click();
    }
    await sender.page.getByTitle('Start screen share', { exact: true }).waitFor({ timeout });
    await waitNoScreen(receiver.page);
    done('screen-stop');
    stage('voice-after-stop');
    output.audio.afterStop = await measure(receiver.page, mono, 'mono');
    assert(output.audio.afterStop.result === 'pass');
    done('voice-after-stop');
    output.status = 'pass';
    delete output.failedStage;
  } catch {
    // Playwright errors can include credentials, origins or app data. Only the
    // fixed stage name and measurements are persisted. Debug locally if needed.
  } finally {
    const closed = await Promise.allSettled(launched.map(browser => browser.close()));
    if (closed.some(result => result.status === 'rejected')) {
      output.status = 'fail'; output.failedStage = 'cleanup';
    }
  }
  return output;
}

async function main() {
  const [manifestPath, outputPath, caseId, ...extra] = process.argv.slice(2);
  if (!manifestPath || !outputPath || extra.length) throw Error('Usage: run.mjs <manifest.json> <new-report.json> [case-id]');
  const manifest = validateManifest(JSON.parse(await readFile(manifestPath, 'utf8')));
  const passwords = {};
  for (const server of Object.values(manifest.servers)) for (const account of server.accounts) {
    const value = process.env[account.passwordEnv];
    if (!value) throw Error('Required test password environment variable missing');
    passwords[account.passwordEnv] = value;
  }
  const matrix = buildMatrix().filter(row => !caseId || row.id === caseId);
  if (!matrix.length) throw Error('Unknown case ID');
  const { chromium, firefox } = await import('@playwright/test');
  // Reserve the report before launching browsers; never overwrite evidence.
  const file = await open(outputPath, 'wx', 0o600);
  const results = [];
  try {
    for (const row of matrix) {
      const result = await runCase(row, manifest, { chromium, firefox }, passwords);
      results.push(result);
      process.stderr.write(`${row.id}: ${result.status}${result.failedStage ? ` (${result.failedStage})` : ''}\n`);
    }
  } finally {
    try {
      const revisions = Object.fromEntries(['clients', 'servers'].map(kind => [kind,
        Object.fromEntries(Object.entries(manifest[kind]).map(([product, value]) => [product, value.revision]))]));
      await file.writeFile(JSON.stringify({ version: 1, method: 'synthetic-capture-real-app-sfu',
        revisionSource: 'operator-supplied', revisions, os: { platform: platform(), release: release(), arch: arch() },
        results, summary: summarize(results) }, null, 2) + '\n');
    } finally { await file.close(); }
  }
  if (results.length !== matrix.length || results.some(row => row.status !== 'pass')) process.exitCode = 1;
}
main().catch(() => {
  process.stderr.write('Interop setup failed. Check manifest, test password variables, browser installation and output path.\n');
  process.exitCode = 2;
});
