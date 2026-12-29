import type { Page } from '@playwright/test';
import { expect, loginAs, test } from './fixtures';

const popOut = async (page: Page) => {
  const [popout] = await Promise.all([
    page.context().waitForEvent('page'),
    page.getByRole('button', { name: 'Open in its own window' }).click()
  ]);

  return popout;
};

const openInWindow = async (page: Page, label: string) => {
  await page.getByRole('button', { name: label, exact: true }).click();

  return popOut(page);
};

test.beforeEach(async ({ page }) => {
  await loginAs(page, 'testowner', 'password123');
});

test('two plugin pages run in windows of their own at the same time', async ({
  page
}) => {
  const board = await openInWindow(page, 'Board');
  const navigation = await openInWindow(page, 'Navigation');

  await board.getByRole('button', { name: 'Add point' }).click();
  await board.getByRole('button', { name: 'Add point' }).click();
  await expect(board.getByTestId('board-count')).toHaveText('2');
  await expect(navigation.getByText('navigation page')).toBeVisible();

  // the plugin runs in its window, not only its picture is there
  await board.keyboard.press('w');
  await expect(board.locator('html')).toHaveAttribute('data-board-key', 'w');
  await expect(page.locator('html')).not.toHaveAttribute('data-board-key');

  // going elsewhere in the app does not touch them
  await page.getByText('General', { exact: true }).first().click();
  await expect(board.getByTestId('board-count')).toHaveText('2');
  await expect(page.getByTestId('e2e-board')).toHaveCount(0);
});

test('a plugin page comes back from its window', async ({ page }) => {
  const board = await openInWindow(page, 'Board');

  await expect(board.getByTestId('e2e-board')).toBeVisible();
  await expect(page.getByTestId('e2e-board')).toHaveCount(0);
  await expect(
    page.getByText('This page is open in its own window.')
  ).toBeVisible();

  await Promise.all([
    board.waitForEvent('close'),
    page.getByRole('button', { name: 'Bring back' }).last().click()
  ]);
  await expect(page.getByTestId('e2e-board')).toBeVisible();

  // also when the window is closed by hand
  const again = await popOut(page);

  await expect(again.getByTestId('e2e-board')).toBeVisible();
  await again.close({ runBeforeUnload: true });
  await expect(page.getByTestId('e2e-board')).toBeVisible();
});

test('plugin windows close with the app', async ({ page }) => {
  const board = await openInWindow(page, 'Board');

  await expect(board.getByTestId('e2e-board')).toBeVisible();
  await Promise.all([board.waitForEvent('close'), page.reload()]);
});
