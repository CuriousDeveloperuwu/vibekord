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
    // the small headless build refuses fullscreen in a window that a page opened
    channel: 'chromium',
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
    sender,
    receiver,
    close: async () => {
      await sending.close();
      if (receiving !== sending) await receiving.close();
    }
  };
};

test.describe('watching a stream', () => {
  test.setTimeout(120_000);

  let sender: Page;
  let receiver: Page;
  let close: (() => Promise<void>) | undefined;

  test.beforeEach(async ({ baseURL }) => {
    ({ sender, receiver, close } = await startStream(baseURL!));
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
    const video = popout.locator('[class~="group/screen-share-card"] video');

    await expectToKeepPlaying(video, popout);
    await expect(cardVideo()).toHaveCount(0);

    // this window cannot go fullscreen in chromium, the grid fills it instead
    const filled = popout.locator('[data-grid-fullscreen="true"]');

    await video.hover();
    await popout.getByRole('button', { name: 'Grid fullscreen' }).click();
    await expect(filled).toHaveCount(1);
    await popout.getByRole('button', { name: 'Exit grid fullscreen' }).click();
    await expect(filled).toHaveCount(0);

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

  test('goes on while the sender has voice and a plugin in windows', async () => {
    const [voice] = await Promise.all([
      sender.context().waitForEvent('page'),
      sender
        .getByRole('button', { name: 'Open voice in its own window' })
        .click()
    ]);

    await sender.getByRole('button', { name: 'Board', exact: true }).click();

    const [plugin] = await Promise.all([
      sender.context().waitForEvent('page'),
      sender
        .getByRole('button', { name: 'Open in its own window', exact: true })
        .click()
    ]);

    await plugin.getByRole('button', { name: 'Add point' }).click();
    await expect(plugin.getByTestId('board-count')).toHaveText('1');
    await expect(voice.locator('[data-card-id]')).toHaveCount(3);
    await expectToKeepPlaying(cardVideo(), receiver);
    expect(voice.isClosed()).toBe(false);
  });

  test('has the controls of the voice channel in its own window', async () => {
    // a normal window like in the desktop app, only that one can go fullscreen
    await receiver.evaluate(() =>
      Object.defineProperty(window, 'documentPictureInPicture', {
        value: undefined
      })
    );

    const [popout] = await Promise.all([
      receiver.context().waitForEvent('page'),
      receiver
        .getByRole('button', { name: 'Open voice in its own window' })
        .click()
    ]);
    const errors: string[] = [];
    const tiles = popout.locator('[data-card-id]');
    const screen = popout.locator('[data-card-id^="screen-share-"]');
    const video = screen.locator('video');

    popout.on('pageerror', ({ message }) => errors.push(message));
    receiver.on('pageerror', ({ message }) => errors.push(message));

    await popout.setViewportSize({ width: 900, height: 600 });
    await expect(tiles).toHaveCount(3);

    // the menu has to open in this window and hide the people without video
    await popout.getByRole('button', { name: 'Voice Options' }).last().click();
    const options = popout.locator('[data-slot="popover-content"]');

    await expect(options).toBeVisible();
    await expect(receiver.locator('[data-slot="popover-content"]')).toHaveCount(
      0
    );
    await options
      .getByText('Hide non-video participants', { exact: true })
      .click();
    await expect(tiles).toHaveCount(1);
    await options
      .getByText('Hide non-video participants', { exact: true })
      .click();
    await expect(tiles).toHaveCount(3);
    await popout.keyboard.press('Escape');
    await expect(options).toHaveCount(0);

    // the picture settings of a stream, with the enhancement drawing here
    await screen.hover();
    await popout
      .getByRole('button', { name: 'Stream appearance', exact: true })
      .click();
    await options.locator('select').first().selectOption('cas');
    await expect(screen.locator('canvas')).toBeVisible();
    await popout.keyboard.press('Escape');

    await video.click();
    await expect(screen).toHaveAttribute('data-focused', 'true');
    await screen.hover();
    await popout
      .getByRole('button', { name: 'Show/hide participants' })
      .click();
    await expect(tiles.filter({ visible: true })).toHaveCount(1);

    // the tile follows the size of this window
    await popout.setViewportSize({ width: 600, height: 400 });
    await expect
      .poll(async () => (await screen.boundingBox())?.width)
      .toBeLessThan(601);

    await popout.getByRole('button', { name: 'Grid fullscreen' }).click();
    await expect
      .poll(() => popout.evaluate(() => !!document.fullscreenElement))
      .toBe(true);
    await expectToKeepPlaying(video, popout);
    await popout.mouse.move(200, 200);
    await popout.getByRole('button', { name: 'Voice Options' }).last().click();
    await expect(options).toBeVisible();
    await popout.keyboard.press('Escape');
    await popout.getByRole('button', { name: 'Exit grid fullscreen' }).click();
    await expect
      .poll(() => popout.evaluate(() => !!document.fullscreenElement))
      .toBe(false);

    expect(errors).toEqual([]);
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
