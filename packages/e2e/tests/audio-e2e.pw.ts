import { chromium, type Page, type WebSocketRoute } from '@playwright/test';
import { TestId } from '@sharkord/shared';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFixture } from '../../scripts/opus-audit/output-audit.mjs';
import { expect, loginAs, test } from './fixtures';

// Real app and SFU, synthetic input. Do not silently include this in unrelated
// UI suites, or run with the shared e2e identities concurrently.
test.skip(
  process.env.VIBEKORD_AUDIO_E2E !== '1',
  'Opt-in real SFU audio audit'
);
test.describe.configure({ mode: 'default' });

const mono = 'audio[data-user-id="1"]'; // seeded testowner, id 1
const stereo = '[class~="group/screen-share-card"] audio';
const pttAction = 'core:push-to-talk';
const localPath = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url));

type TAudioResult = {
  result: 'pass' | 'fail' | 'inconclusive';
  playback: { muted: boolean; paused: boolean; volume: number };
};

const join = async (page: Page) => {
  await page
    .getByTestId(TestId.CHANNEL_ITEM)
    .filter({ has: page.getByText('Voice', { exact: true }) })
    .click({ force: true });
  await expect(page.getByText('Voice connected', { exact: true })).toBeVisible({
    timeout: 30_000
  });
};

for (const ptt of [false, true]) {
  test(
    ptt
      ? 'PTT press/release reaches actual receiver'
      : 'mono, stereo, mute and deafen over SFU',
    async ({ baseURL }, testInfo) => {
      test.setTimeout(180_000);
      if (!baseURL) throw new Error('E2E baseURL is required');
      const directory = await mkdtemp(
        path.join(tmpdir(), 'vibekord-audio-0070-')
      );
      let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
      try {
        const wav = path.join(directory, 'mono.wav');
        await writeFile(wav, createFixture('mono'));
        browser = await chromium.launch({
          args: [
            '--use-fake-device-for-media-stream',
            '--use-fake-ui-for-media-stream',
            `--use-file-for-fake-audio-capture=${wav}`,
            '--autoplay-policy=no-user-gesture-required',
            '--disable-background-timer-throttling',
            '--disable-renderer-backgrounding'
          ]
        });
        const senderContext = await browser.newContext({
          baseURL,
          locale: 'en-US',
          permissions: ['microphone']
        });
        const receiverContext = await browser.newContext({
          baseURL,
          locale: 'en-US',
          permissions: ['microphone']
        });
        const sender = await senderContext.newPage();
        const receiver = await receiverContext.newPage();
        // Set capture preferences before app bootstrap in these disposable profiles.
        for (const page of [sender, receiver]) {
          page.setDefaultTimeout(15_000);
          await page.addInitScript(
            `localStorage.setItem('sharkord-devices-settings', JSON.stringify({noiseSuppression:'none', echoCancellation:false, autoGainControl:false, noiseGateEnabled:false, shareSystemAudio:true})); localStorage.setItem('sharkord-language','en');`
          );
        }
        let bridge: WebSocketRoute | undefined;
        let pttBound = false;
        let rejectNextShareState = false;
        let rejectedShareState = false;
        if (ptt) {
          await sender.addInitScript(
            `localStorage.setItem('sharkord-hotkeys-enabled','true');localStorage.setItem('sharkord-mic-mode','push-to-talk');localStorage.setItem('sharkord-hotkey-bridge-token','test-only-0070');localStorage.setItem('sharkord-hotkey-bindings',JSON.stringify([{actionId:'core:push-to-talk',combo:'Ctrl+Shift+P'}]));`
          );
          // Simulate only the local hotkey bridge protocol; no physical key or OS portal claim.
          await sender.routeWebSocket('ws://127.0.0.1:47821', (socket) => {
            socket.onMessage((raw) => {
              const message = JSON.parse(String(raw)) as {
                type?: string;
                bindings?: { id: string }[];
              };
              if (message.type === 'hello') {
                bridge = socket;
                socket.send(
                  JSON.stringify({
                    type: 'ready',
                    capabilities: { keyUp: true }
                  })
                );
              } else if (message.type === 'bindings') {
                pttBound = !!message.bindings?.some(
                  (binding) => binding.id === pttAction
                );
              }
            });
          });
        } else {
          await sender.addInitScript({
            path: localPath('./fixtures/audio/synthetic-display.js')
          });
          await sender.routeWebSocket(
            (url) => url.port === '4991',
            (socket) => {
              const server = socket.connectToServer();
              socket.onMessage((raw) => {
                if (rejectNextShareState && typeof raw === 'string') {
                  let request:
                    { id?: number; params?: { path?: string } } | undefined;
                  try {
                    request = JSON.parse(raw);
                  } catch {
                    // tRPC keepalive frames are not JSON
                  }
                  if (request?.params?.path === 'voice.updateState') {
                    rejectNextShareState = false;
                    rejectedShareState = true;
                    socket.send(
                      JSON.stringify({
                        id: request.id,
                        error: {
                          message: 'Injected share state failure',
                          code: -32603,
                          data: {
                            code: 'INTERNAL_SERVER_ERROR',
                            httpStatus: 500
                          }
                        }
                      })
                    );
                    return;
                  }
                }
                server.send(raw);
              });
            }
          );
        }
        await loginAs(sender, 'testowner', 'password123');
        await loginAs(receiver, 'usera', 'password123');
        if (ptt)
          await expect
            .poll(() => !!bridge && pttBound, { timeout: 15_000 })
            .toBe(true);
        await join(sender);
        await join(receiver);
        // the microphone control is enabled only after joining voice
        await receiver.getByTitle(/^Mute microphone/).click();
        await receiver.addScriptTag({
          path: localPath('../../scripts/opus-audit/measure.js')
        });
        await receiver.addScriptTag({
          path: localPath('./fixtures/audio/receiver-probe.js')
        });
        const measure = async (
          phase: string,
          selector: string,
          mode: 'mono' | 'stereo' | 'silence',
          muted = false
        ) => {
          await receiver.bringToFront();
          await expect
            .poll(
              () =>
                receiver.evaluate<boolean>(
                  `vibekordAudioAudit0070.ready(${JSON.stringify(selector)})`
                ),
              { timeout: 30_000 }
            )
            .toBe(true);
          const result = await receiver.evaluate<TAudioResult>(
            `vibekordAudioAudit0070.measure(${JSON.stringify(selector)}, ${JSON.stringify(mode)})`
          );
          await testInfo.attach(phase, {
            body: JSON.stringify(result, null, 2),
            contentType: 'application/json'
          });
          expect(result.result, phase).toBe('pass');
          expect(result.playback.muted, phase).toBe(muted);
          if (!muted && mode !== 'silence') {
            expect(result.playback.paused, phase).toBe(false);
            expect(result.playback.volume, phase).toBeGreaterThan(0);
          }
        };
        const press = (phase: 'down' | 'up') => {
          if (!bridge || !pttBound)
            throw new Error('PTT bridge lost its binding');
          bridge.send(JSON.stringify({ type: 'event', id: pttAction, phase }));
        };
        if (ptt) {
          await measure('ptt-initially-closed', mono, 'silence');
          press('down');
          await expect(sender.getByTitle(/^Mute microphone/)).toBeVisible();
          await measure('ptt-held', mono, 'mono');
          press('up');
          await expect(sender.getByTitle(/^Unmute microphone/)).toBeVisible();
          await measure('ptt-released', mono, 'silence');
          // A rapid tap must not leave the microphone open.
          press('down');
          press('up');
          await expect(sender.getByTitle(/^Unmute microphone/)).toBeVisible();
          await measure('ptt-rapid-tap', mono, 'silence');
        } else {
          await measure('open-microphone', mono, 'mono');
          await sender.getByTitle(/^Mute microphone/).click();
          await measure('muted-microphone', mono, 'silence');
          await sender.getByTitle(/^Unmute microphone/).click();
          await measure('unmuted-microphone', mono, 'mono');
          await receiver.getByTitle(/^Deafen \(/).click();
          // The decoded track may still carry sound while the element is muted.
          // Never mistake the raw track measurement for physical speaker output.
          await expect
            .poll(() =>
              receiver
                .locator(mono)
                .evaluate((element) => Reflect.get(element, 'muted') === true)
            )
            .toBe(true);
          await receiver.getByTitle(/^Undeafen \(/).click();
          await expect
            .poll(() =>
              receiver
                .locator(mono)
                .evaluate((element) => Reflect.get(element, 'muted') === true)
            )
            .toBe(false);
          await measure('undeafened-microphone', mono, 'mono');
          await sender
            .getByTitle('Start screen share', { exact: true })
            .click();
          await receiver
            .getByRole('button', { name: /Watch stream|Resume stream/ })
            .click();
          await measure('screen-stereo', stereo, 'stereo');
          const sourceVideo = sender.locator(
            '[class~="group/screen-share-card"] video'
          );
          const sourceLoss = sender
            .getByRole('status')
            .filter({ hasText: 'Stream source lost' });
          const signalSource = (event: 'mute' | 'unmute') =>
            sourceVideo.evaluate((element, signal) => {
              const stream = Reflect.get(element, 'srcObject') as {
                getVideoTracks: () => EventTarget[];
              } | null;
              const [video] = stream?.getVideoTracks() ?? [];
              if (!video) throw new Error('No sender video track');
              video.dispatchEvent(new Event(signal));
            }, event);
          await signalSource('mute');
          await expect(sourceLoss).toBeVisible();
          await sender
            .getByRole('button', { name: 'Wait', exact: true })
            .click();
          await expect(sourceLoss).toBeVisible();
          await signalSource('unmute');
          await expect(sourceLoss).toBeHidden();
          const shareCard = receiver.locator(
            '[class~="group/screen-share-card"]'
          );
          const shareVideo = shareCard.locator('video');
          const shareTile = shareCard.locator(
            'xpath=ancestor::*[@data-card-id][1]'
          );
          const participant = receiver
            .locator('[data-card-id]')
            .filter({
              hasNot: shareCard
            })
            .first();
          await shareVideo.click();
          await expect(shareTile).toHaveAttribute('data-focused', 'true');
          await participant.click({ position: { x: 16, y: 55 } });
          await expect(participant).toHaveAttribute('data-focused', 'true');
          await expect(
            shareCard.locator('[data-voice-overlay]:visible')
          ).toHaveCount(0);
          await participant.click({ position: { x: 16, y: 55 } });
          await expect(receiver.locator('[data-focused]')).toHaveCount(0);
          await receiver
            .getByRole('button', { name: 'Grid fullscreen' })
            .click();
          await expect
            .poll(() => receiver.evaluate(() => !!document.fullscreenElement))
            .toBe(true);
          await shareVideo.click();
          await expect(shareTile).toHaveAttribute('data-focused', 'true');
          await shareCard.hover();
          const streamVolume = shareCard.getByRole('slider', {
            name: 'Stream volume'
          });
          await expect(streamVolume).toBeVisible();
          await expect(
            shareCard.getByTitle('Fullscreen', { exact: true })
          ).toHaveCount(0);
          await streamVolume.focus();
          await streamVolume.press('Home');
          await streamVolume.press('ArrowRight');
          await expect(streamVolume).toHaveValue('1');
          await shareCard.getByRole('button', { name: 'Mute stream' }).click();
          await expect(streamVolume).toHaveValue('0');
          await expect(shareTile).toHaveAttribute('data-focused', 'true');
          await shareCard
            .getByRole('button', { name: 'Unmute stream' })
            .click();
          await expect(streamVolume).toHaveValue('1');
          await shareVideo.click();
          await expect(receiver.locator('[data-focused]')).toHaveCount(0);
          await receiver.evaluate(() => document.exitFullscreen());
          await expect
            .poll(() =>
              shareVideo.evaluate((element) => {
                const video = element as HTMLVideoElement;
                return video.readyState >= 2 && video.videoWidth > 0;
              })
            )
            .toBe(true);
          await shareCard.hover();
          await shareCard.getByTitle('Highlights', { exact: true }).click();
          const clipEditor = receiver.getByRole('dialog', {
            name: 'Create clip'
          });
          await expect(
            clipEditor.getByRole('button', {
              name: 'Disable clipping for this streamer'
            })
          ).toBeVisible();
          const saveClip = clipEditor.getByRole('button', {
            name: 'Save clip'
          });
          await expect(saveClip).toBeEnabled({ timeout: 20000 });
          await expect(clipEditor.getByRole('slider')).toHaveCount(3);
          await expect
            .poll(() =>
              clipEditor.locator('video').evaluate((element) => {
                const video = element as HTMLVideoElement;
                return (
                  video.readyState >= 2 &&
                  video.videoWidth > 0 &&
                  video.videoHeight > 0 &&
                  Number.isFinite(video.duration) &&
                  video.duration <= 300
                );
              })
            )
            .toBe(true);
          const videoBounds = await clipEditor
            .locator('[data-clip-preview] video')
            .boundingBox();
          const dockBounds = await clipEditor
            .locator('[data-clip-dock]')
            .boundingBox();
          expect(videoBounds?.height ?? 0).toBeGreaterThan(100);
          expect(
            (videoBounds?.y ?? 0) + (videoBounds?.height ?? 0)
          ).toBeLessThanOrEqual(dockBounds?.y ?? 0);
          const beforePlayback = await clipEditor
            .locator('video')
            .evaluate((element) => (element as HTMLVideoElement).currentTime);
          await clipEditor
            .getByRole('button', { name: 'Play selection' })
            .click();
          await expect
            .poll(() =>
              clipEditor
                .locator('video')
                .evaluate(
                  (element) => (element as HTMLVideoElement).currentTime
                )
            )
            .toBeGreaterThan(beforePlayback + 0.05);
          await clipEditor
            .getByRole('textbox', { name: /Clip title/ })
            .fill('SFU replay test');
          const [clipDownload] = await Promise.all([
            receiver.waitForEvent('download'),
            saveClip.click()
          ]);
          expect(clipDownload.suggestedFilename()).toBe(
            'Vibekord-SFU replay test.webm'
          );
          await clipDownload.saveAs(path.join(directory, 'highlight.webm'));
          await shareVideo.evaluate((element) => {
            const stream = Reflect.get(element, 'srcObject') as {
              getVideoTracks: () => EventTarget[];
            } | null;
            if (!stream) throw new Error('No stream');
            const [track] = stream.getVideoTracks();
            if (!track) throw new Error('No video track');
            track.dispatchEvent(new Event('mute'));
          });
          await expect(clipEditor).toBeHidden({ timeout: 6000 });
          await shareCard.hover();
          const appearance = shareCard.getByTitle('Stream appearance');
          await appearance.click();
          await expect(appearance).toHaveAttribute('aria-expanded', 'true');
          await receiver
            .getByRole('combobox', { name: /^Crop to/ })
            .selectOption('1:1');
          // the decoded synthetic display is 16:9; a square crop must clip the
          // sides, not squeeze the video down to the square viewport.
          const viewport = shareVideo.locator('xpath=..');
          await expect
            .poll(async () => {
              const [video, frame] = await Promise.all([
                shareVideo.boundingBox(),
                viewport.boundingBox()
              ]);
              if (!video || !frame || !video.height || !frame.height)
                return false;
              return (
                Math.abs(frame.width / frame.height - 1) < 0.02 &&
                Math.abs(video.width / video.height - 640 / 360) < 0.02 &&
                video.x < frame.x &&
                video.x + video.width > frame.x + frame.width
              );
            })
            .toBe(true);
          await receiver
            .getByRole('combobox', { name: /^Crop to/ })
            .selectOption('9:16');
          await expect
            .poll(async () => {
              const frame = await viewport.boundingBox();
              return frame ? frame.width / frame.height : 0;
            })
            .toBeCloseTo(9 / 16, 2);
          await receiver
            .getByRole('button', { name: 'Reset', exact: true })
            .click();
          await receiver.keyboard.press('Escape');
          await expect(receiver.getByTitle('External OBS / WHIP')).toHaveCount(
            0
          );
          const benchmark = receiver.getByTitle('Real stream benchmark');
          await expect(benchmark).toHaveCount(0);
          if (process.env.VITE_VIBEKORD_BENCHMARK === '1') {
            await receiver.getByTestId(TestId.USER_SETTINGS_TRIGGER).click();
            await receiver
              .getByRole('button', { name: 'Devices', exact: true })
              .click();
            await expect(
              receiver.getByTitle('External OBS / WHIP')
            ).toBeVisible();
            await benchmark.click();
            await receiver
              .getByRole('button', { name: 'Run 75-second benchmark' })
              .click();
            const preview = receiver
              .getByRole('dialog')
              .filter({
                hasText: 'OBS vs Chromium · real stream benchmark'
              })
              .locator('video');
            await expect
              .poll(() =>
                preview.evaluate((video) => Reflect.get(video, 'currentTime'))
              )
              .toBeGreaterThan(0);
            await receiver
              .getByRole('button', { name: 'Cancel', exact: true })
              .click();
            await expect(preview).toBeHidden();
            await receiver.keyboard.press('Escape');
            await receiver.keyboard.press('Escape');
          }
          const streamActions = sender.getByTitle('Stream actions', {
            exact: true
          });
          const originalTracks = await sender.evaluateHandle<
            { readyState: string }[]
          >('globalThis.vibekordDisplayAudit.getTracks()');
          try {
            await streamActions.click();
            await sender.getByRole('button', { name: 'Switch source' }).click();
            await expect
              .poll(() =>
                originalTracks.evaluate((tracks) =>
                  tracks.every((track) => track.readyState === 'ended')
                )
              )
              .toBe(true);
            await measure('screen-stereo-after-switch', stereo, 'stereo');
          } finally {
            await originalTracks.dispose();
          }
          await streamActions.click();
          await sender.getByRole('button', { name: 'Stop stream' }).click();
          await expect
            .poll(
              () =>
                receiver.evaluate<boolean>(
                  `vibekordAudioAudit0070.ready(${JSON.stringify(stereo)})`
                ),
              { timeout: 15_000 }
            )
            .toBe(false);
          await measure('voice-after-screen-stop', mono, 'mono');
          rejectNextShareState = true;
          await sender
            .getByTitle('Start screen share', { exact: true })
            .click();
          await expect.poll(() => rejectedShareState).toBe(true);
          await expect
            .poll(() =>
              sender.evaluate<boolean>(
                'globalThis.vibekordDisplayAudit?.getTracks().every(track => track.readyState === "ended")'
              )
            )
            .toBe(true);
          await expect(
            sender.getByTitle('Start screen share', { exact: true })
          ).toBeVisible();
          await measure('voice-after-failed-screen-start', mono, 'mono');
        }
      } finally {
        try {
          await browser?.close();
        } finally {
          await rm(directory, { recursive: true, force: true });
        }
      }
    }
  );
}
