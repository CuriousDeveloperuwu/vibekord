import { devices, type Page } from '@playwright/test';
import type { TPluginStore } from '@sharkord/shared';
import { TestId } from '@sharkord/shared';
import { expect, loginAs, test } from './fixtures';
import { LIVE_MESSAGES_CHANNEL, openChannel } from './helpers/channels';

declare const window: { __SHARKORD_STORE__: TPluginStore };

const openPluginPage = (page: Page, pageId: string) =>
  page.evaluate((id) => {
    window.__SHARKORD_STORE__.actions.openPluginPage('e2e-plugin', id);
  }, pageId);

// some plugins put a layer of their own over the whole page
const coverPage = (page: Page) =>
  page.evaluate(() => {
    const cover = document.createElement('div');

    cover.style.cssText = 'position:fixed;inset:0;z-index:10;background:red';
    document.body.append(cover);
  });

const swipeRight = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const touch = (clientX: number) => [
      new Touch({ identifier: 1, target: element, clientX, clientY: 200 })
    ];

    for (const [type, x] of [
      ['touchstart', 100],
      ['touchmove', 300],
      ['touchend', 300]
    ] as const) {
      element.dispatchEvent(
        new TouchEvent(type, { bubbles: true, touches: touch(x) })
      );
    }
  });

const expectInsideViewport = async (page: Page, name: string) => {
  const box = await page
    .getByRole('button', { name, exact: true })
    .boundingBox();
  const { width, height } = page.viewportSize()!;

  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(height);
};

for (const name of ['Pixel 7', 'Pixel 7 landscape'] as const) {
  const { defaultBrowserType: _, ...device } = devices[name]!;

  test.describe(name, () => {
    test.use(device);

    test.beforeEach(async ({ page }) => {
      await loginAs(page, 'testowner', 'password123');
    });

    test('starts on the channel list and keeps the header usable', async ({
      page
    }) => {
      await expect(
        page.getByTestId(TestId.CHANNEL_ITEM).first()
      ).toBeInViewport();
      await openChannel(page, LIVE_MESSAGES_CHANNEL);

      // plugins fold away instead of pushing the other buttons off the screen
      const plugin = page.getByTestId('e2e-plugin-topbar');

      await expect(plugin).toBeHidden();
      await expectInsideViewport(page, 'Open Members Sidebar');

      await page.getByRole('button', { name: 'Plugin actions' }).first().tap();
      await expect(plugin).toBeVisible();
      await expectInsideViewport(page, 'Open Members Sidebar');
    });

    test('a plugin page fills the screen and keeps its state', async ({
      page
    }) => {
      await openPluginPage(page, 'board');

      const count = page.getByTestId('board-count');

      await page.getByRole('button', { name: 'Add point' }).tap();
      await expect(count).toHaveText('1');

      await page.getByRole('button', { name: 'Fullscreen', exact: true }).tap();
      const expanded = page.locator('[data-expanded]');

      await expect(expanded).toBeVisible();
      expect(await expanded.boundingBox()).toMatchObject({
        x: 0,
        y: 0,
        ...page.viewportSize()!
      });
      await expect(count).toHaveText('1');

      await page.getByRole('button', { name: 'Exit fullscreen' }).tap();
      await expect(expanded).toHaveCount(0);
      await expect(count).toHaveText('1');
    });

    test('a plugin page fills the screen without the fullscreen api', async ({
      page
    }) => {
      await page.evaluate(() => {
        Object.assign(Element.prototype, { requestFullscreen: undefined });
      });
      await openPluginPage(page, 'board');
      await page.getByRole('button', { name: 'Fullscreen', exact: true }).tap();

      await expect(page.locator('[data-expanded]')).toBeVisible();
      await page.goBack();
      await expect(page.locator('[data-expanded]')).toHaveCount(0);
      await expect(page.getByTestId('e2e-board')).toBeVisible();
    });

    test('fullscreen can be left while a plugin covers the page', async ({
      page
    }) => {
      await openPluginPage(page, 'board');
      await coverPage(page);
      await page
        .getByRole('button', { name: 'Fullscreen', exact: true })
        .dispatchEvent('click');

      const expanded = page.locator('[data-expanded]');

      await expect(expanded).toBeVisible();
      await page.getByRole('button', { name: 'Exit fullscreen' }).tap();
      await expect(expanded).toHaveCount(0);
    });

    test('an open drawer is above what a plugin adds to the page', async ({
      page
    }) => {
      const drawer = page.getByTestId(TestId.LEFT_SIDEBAR);

      await openPluginPage(page, 'board');
      await coverPage(page);
      await swipeRight(page, 'main');
      await expect(drawer).toBeInViewport();
      await expect
        .poll(() =>
          drawer.evaluate((element) => {
            const { left, width } = element.getBoundingClientRect();

            return element.contains(
              document.elementFromPoint(left + width / 2, 300)
            );
          })
        )
        .toBe(true);
    });

    test('swipes belong to an open plugin page', async ({ page }) => {
      const drawer = page.getByTestId(TestId.LEFT_SIDEBAR);

      await openPluginPage(page, 'board');
      await swipeRight(page, '[data-testid="e2e-board"]');
      await expect(drawer).not.toBeInViewport();

      await swipeRight(page, 'main');
      await expect(drawer).toBeInViewport();
    });

    test('back leaves a dialog, a channel and the settings in turn', async ({
      page
    }) => {
      await openChannel(page, LIVE_MESSAGES_CHANNEL);
      await page.getByRole('button', { name: 'Search for content...' }).tap();
      await expect(page.getByRole('dialog')).toBeVisible();

      await page.goBack();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(
        page.getByTestId(TestId.MESSAGE_COMPOSE_EDITOR)
      ).toBeInViewport();

      await page.goBack();
      await expect(
        page
          .getByTestId(TestId.CHANNEL_ITEM)
          .filter({ hasText: LIVE_MESSAGES_CHANNEL })
      ).toBeInViewport();

      await page.getByTestId(TestId.USER_SETTINGS_TRIGGER).tap();
      const entry = page
        .getByTestId(TestId.SETTINGS_SIDEBAR_ENTRY)
        .filter({ hasText: 'Appearance' });

      await entry.tap();
      await expect(page.getByRole('radio', { name: 'Ocean' })).toBeVisible();
      await expect(entry).toBeHidden();

      await page.goBack();
      await expect(entry).toBeVisible();
      await page.goBack();
      await expect(entry).toHaveCount(0);
      await expect(page.getByTestId(TestId.SERVER_VIEW)).toBeVisible();
    });
  });
}
