import type { Page } from '@playwright/test';
import { TestId } from '@sharkord/shared';
import { expect, loginAs, test } from './fixtures';

const SPEAKER_AUDIO = 'audio[data-user-id="1"]'; // seeded testowner, id 1

const useSyntheticMicrophone = (page: Page) =>
  page.addInitScript(`
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const oscillator = context.createOscillator();
      const destination = context.createMediaStreamDestination();
      oscillator.connect(destination);
      oscillator.start();
      return destination.stream;
    };
    localStorage.setItem('sharkord-devices-settings', JSON.stringify({
      noiseSuppression: 'none', echoCancellation: false, autoGainControl: false,
      noiseGateEnabled: false
    }));
  `);

// Answers the first matching request with an error, everything else is real.
const failOnce = async (page: Page, path: string) => {
  let failed = false;

  await page.routeWebSocket(
    (url) => url.port === '4991',
    (socket) => {
      const server = socket.connectToServer();

      socket.onMessage((raw) => {
        let request: { id?: number; params?: { path?: string } } | undefined;
        try {
          request = JSON.parse(String(raw));
        } catch {
          // keepalive frames are not JSON
        }
        if (failed || request?.params?.path !== path) {
          server.send(raw);
          return;
        }
        failed = true;
        socket.send(
          JSON.stringify({
            id: request.id,
            error: {
              message: 'Injected voice failure',
              code: -32603,
              data: { code: 'INTERNAL_SERVER_ERROR', httpStatus: 500 }
            }
          })
        );
      });
    }
  );

  return () => failed;
};

const joinVoice = async (page: Page) => {
  await page
    .getByTestId(TestId.CHANNEL_ITEM)
    .filter({ has: page.getByText('Voice', { exact: true }) })
    .click({ force: true });
  await expect(page.getByText('Voice connected', { exact: true })).toBeVisible({
    timeout: 30_000
  });
};

test('a failed voice request never leaves a participant unheard', async ({
  browser,
  baseURL
}) => {
  test.setTimeout(120_000);

  const speakerContext = await browser.newContext({ baseURL, locale: 'en-US' });
  const speaker = await speakerContext.newPage();
  await useSyntheticMicrophone(speaker);
  await loginAs(speaker, 'testowner', 'password123');
  await joinVoice(speaker);

  for (const path of [
    'voice.createConsumerTransport',
    'voice.connectConsumerTransport',
    'voice.consume'
  ]) {
    await test.step(path, async () => {
      const context = await browser.newContext({ baseURL, locale: 'en-US' });
      const listener = await context.newPage();
      await useSyntheticMicrophone(listener);
      const hasFailed = await failOnce(listener, path);
      await loginAs(listener, 'usera', 'password123');
      await joinVoice(listener);

      await expect.poll(hasFailed).toBe(true);
      await expect
        .poll(
          () =>
            listener.evaluate(
              `document.querySelector('${SPEAKER_AUDIO}')?.srcObject
                ?.getAudioTracks()
                .some((track) => track.readyState === 'live' && !track.muted) ?? false`
            ),
          { timeout: 20_000 }
        )
        .toBe(true);
      await context.close();
    });
  }

  await speakerContext.close();
});
