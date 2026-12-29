import { chromium, firefox, type Locator, type Page } from '@playwright/test';
import { TestId } from '@sharkord/shared';
import { fileURLToPath } from 'node:url';
import { expect, loginAs, test } from './fixtures';

// Real app and SFU like audio-e2e.pw.ts, so it is opt-in for the same reasons.
test.skip(
  process.env.VIBEKORD_AUDIO_E2E !== '1',
  'Opt-in real SFU stream test'
);
test.describe.configure({ mode: 'default' });

const channelItem = (page: Page, name: string) =>
  page
    .getByTestId(TestId.CHANNEL_ITEM)
    .filter({ has: page.getByText(name, { exact: true }) });

const joinVoice = async (page: Page) => {
  await channelItem(page, 'Voice').click({ force: true });
  await expect(page.getByText('Voice connected', { exact: true })).toBeVisible({
    timeout: 30_000
  });
};

// the current time of a live stream also goes on without new frames
const countNewFrames = (video: Locator) =>
  video.evaluate(
    (element) =>
      new Promise<number>((resolve) => {
        const target = element as HTMLVideoElement;
        let frames = 0;
        const count = () => {
          frames++;
          target.requestVideoFrameCallback(count);
        };

        target.requestVideoFrameCallback(count);
        setTimeout(() => resolve(frames), 1000);
      })
  );

const expectToKeepPlaying = async (video: Locator, page: Page) => {
  // longer than the delay after which a hidden stream is paused
  await page.waitForTimeout(1500);
  expect(await countNewFrames(video)).toBeGreaterThan(5);
};

const startStream = async (baseURL: string) => {
  const useFirefox = process.env.VIBEKORD_E2E_RECEIVER === 'firefox';
  const sending = await chromium.launch({
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding'
    ]
  });
  const receiving = useFirefox
    ? await firefox.launch({
        firefoxUserPrefs: {
          'media.navigator.streams.fake': true,
          'media.navigator.permission.disabled': true,
          'media.autoplay.default': 0
        }
      })
    : sending;
  const sender = await (
    await sending.newContext({ baseURL, permissions: ['microphone'] })
  ).newPage();
  const receiver = await (
    await receiving.newContext({
      baseURL,
      ...(useFirefox ? {} : { permissions: ['microphone'] })
    })
  ).newPage();

  await sender.addInitScript({
    path: fileURLToPath(
      new URL('./fixtures/audio/synthetic-display.js', import.meta.url)
    )
  });

  for (const page of [sender, receiver]) {
    page.setDefaultTimeout(15_000);
    await page.addInitScript(
      `localStorage.setItem('sharkord-devices-settings', JSON.stringify({shareSystemAudio:true})); localStorage.setItem('sharkord-language','en');`
    );
  }

  await loginAs(sender, 'testowner', 'password123');
  await loginAs(receiver, 'usera', 'password123');
  await joinVoice(sender);
  await joinVoice(receiver);
  await sender.getByTitle('Start screen share', { exact: true }).click();
  await receiver
    .getByRole('button', { name: /Watch stream|Resume stream/ })
    .click();

  return {
    receiver,
    close: async () => {
      await sending.close();
      if (receiving !== sending) await receiving.close();
    }
  };
};

test.describe('watching a stream', () => {
  test.setTimeout(120_000);

  let receiver: Page;
  let close: (() => Promise<void>) | undefined;

  test.beforeEach(async ({ baseURL }) => {
    ({ receiver, close } = await startStream(baseURL!));
  });

  test.afterEach(() => close?.());

  const cardVideo = () =>
    receiver.locator('[class~="group/screen-share-card"] video');

  test('goes on in fullscreen', async () => {
    await expectToKeepPlaying(cardVideo(), receiver);
    await cardVideo().click();
    await receiver.getByRole('button', { name: 'Grid fullscreen' }).click();
    await expect
      .poll(() => receiver.evaluate(() => !!document.fullscreenElement))
      .toBe(true);
    await expectToKeepPlaying(cardVideo(), receiver);
  });

  test('goes on in its own window', async () => {
    await expectToKeepPlaying(cardVideo(), receiver);

    const [popout] = await Promise.all([
      receiver.context().waitForEvent('page'),
      receiver
        .getByRole('button', { name: 'Open voice in its own window' })
        .click()
    ]);
    const video = popout.locator('[data-testid="voice-popout-tile"] video');

    await expectToKeepPlaying(video, popout);
    await expect(cardVideo()).toHaveCount(0);

    await channelItem(receiver, 'General').click({ force: true });
    await expectToKeepPlaying(video, popout);

    const audio = receiver.locator('audio');

    await expect
      .poll(() =>
        audio.evaluateAll(
          (elements) =>
            elements.filter((element) => !(element as HTMLAudioElement).paused)
              .length
        )
      )
      .toBeGreaterThanOrEqual(2);

    await popout.getByRole('button', { name: 'Bring voice back' }).click();
    await expectToKeepPlaying(cardVideo(), receiver);
  });

  test('goes on in picture-in-picture outside of the voice channel', async () => {
    await expectToKeepPlaying(cardVideo(), receiver);
    await cardVideo().hover();
    await receiver
      .getByRole('button', { name: 'Picture-in-Picture' })
      .first()
      .click();
    await expect
      .poll(() => receiver.evaluate(() => !!document.pictureInPictureElement))
      .toBe(true);
    await channelItem(receiver, 'General').click({ force: true });
    await expect(cardVideo()).toHaveCount(0);

    // the shared picture-in-picture video is the last one in the body
    await expectToKeepPlaying(receiver.locator('body > video'), receiver);
  });
});
