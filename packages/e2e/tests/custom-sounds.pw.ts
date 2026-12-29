import type { Page } from '@playwright/test';
import { createFixture } from '../../scripts/opus-audit/output-audit.mjs';
import { expect, loginAs, test } from './fixtures';

const openSoundSettings = async (page: Page) => {
  await page.getByTestId('user-settings-trigger').click();
  await page
    .getByRole('button', { name: 'Notifications', exact: true })
    .click();
  await page.getByRole('button', { name: 'Customize sounds' }).click();
  return page.getByRole('dialog', { name: 'Notification sounds' });
};

test('custom notification audio is previewable, persists locally and can be reset', async ({
  page
}) => {
  await loginAs(page, 'testowner', 'password123');
  let dialog = await openSoundSettings(page);
  const event = () =>
    dialog.getByText('Message received', { exact: true }).locator('../..');
  await expect(event().getByText('Default sound')).toBeVisible();

  const wav = Buffer.from(createFixture('mono').subarray(0, 44 + 48_000 * 2));
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.writeUInt32LE(wav.length - 44, 40);
  await event().locator('input[type=file]').setInputFiles({
    name: 'notification.wav',
    mimeType: 'audio/wav',
    buffer: wav
  });
  await expect(event().getByText('notification.wav')).toBeVisible();

  await page.evaluate(() => {
    const original = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      document.documentElement.dataset.soundPreview = 'played';
      return original.apply(this, args);
    };
  });
  await event().getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute(
    'data-sound-preview',
    'played'
  );

  // only sounds of your own have a volume, each one its own
  const volume = () => dialog.getByRole('slider');
  await expect(volume()).toHaveCount(1);
  await expect(volume()).toHaveAttribute('aria-valuenow', '100');
  await volume().press('ArrowLeft');
  await volume().press('ArrowLeft');
  await expect(event().getByText('90%')).toBeVisible();

  await loginAs(page, 'testowner', 'password123');
  dialog = await openSoundSettings(page);
  await expect(event().getByText('notification.wav')).toBeVisible();
  await expect(volume()).toHaveAttribute('aria-valuenow', '90');
  await event().getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(event().getByText('Default sound')).toBeVisible();
  await expect(volume()).toHaveCount(0);
});
