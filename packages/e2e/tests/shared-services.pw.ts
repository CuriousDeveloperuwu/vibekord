import type { Browser, Page } from '@playwright/test';
import {
  DESKTOP_BRIDGE_VERSION,
  TestId,
  type TDesktopOwnSharedService,
  type TDesktopSharedServiceAnswer,
  type TDesktopSharedServiceConnection,
  type TDesktopSharedServiceRequest
} from '@sharkord/shared';
import { expect, loginAs, test } from './fixtures';

type TFakeApp = {
  ask?: (
    request: TDesktopSharedServiceRequest
  ) => Promise<TDesktopSharedServiceAnswer>;
  setConnections?: (connections: TDesktopSharedServiceConnection[]) => void;
  setOwn?: (services: TDesktopOwnSharedService[]) => void;
  changes: { serviceId: string; isOn: boolean }[];
};

type TAppWindow = Window & { fakeApp: TFakeApp };

// the page runs as in the app, but the ports are only pretended
const openApp = async (browser: Browser) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.addInitScript((version) => {
    const fakeApp: TFakeApp = { changes: [] };
    const known: Record<string, unknown> = {
      setHotkeys: async () => [],
      onSharedServiceRequest: (handler: TFakeApp['ask']) => {
        fakeApp.ask = handler;
      },
      onSharedServiceConnections: (handler: TFakeApp['setConnections']) => {
        fakeApp.setConnections = handler;
      },
      onOwnSharedServices: (handler: TFakeApp['setOwn']) => {
        fakeApp.setOwn = handler;
      },
      setDirectConnection: async (serviceId: string, isOn: boolean) => {
        fakeApp.changes.push({ serviceId, isOn });

        return isOn;
      }
    };
    const bridge = new Proxy(known, {
      get: (target, name) => {
        const key = String(name);

        if (target[key]) return target[key];
        if (key.startsWith('on')) return () => () => {};

        return async () => null;
      }
    });

    Object.assign(window, {
      fakeApp,
      sharkordDesktop: { version, connect: () => bridge }
    });
  }, DESKTOP_BRIDGE_VERSION);
  await loginAs(page, 'testowner', 'password123');

  return page;
};

const share = (page: Page, name: string, port: number) =>
  page.evaluate(
    async ([serviceName, servicePort]) => {
      const { fakeApp } = window as unknown as TAppWindow;

      return fakeApp.ask?.({
        type: 'share',
        offer: {
          name: serviceName,
          ports: [
            { protocol: 'tcp', port: servicePort },
            { protocol: 'tcp', port: servicePort + 1 }
          ],
          allowedUserIds: null
        }
      });
    },
    [name, port] as const
  );

test('shows shared services with the garage and folds them away', async ({
  browser,
  page
}) => {
  await loginAs(page, 'testowner', 'password123');

  await page.getByTestId(TestId.SERVER_MENU_TRIGGER).click();
  await page.getByTestId(TestId.SERVER_MENU_SERVER_SETTINGS).click();
  await page
    .getByTestId(TestId.SETTINGS_SIDEBAR_ENTRY)
    .filter({ hasText: 'Shared services' })
    .click();
  await page.getByRole('switch', { name: 'Allow shared services' }).click();
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByText('Settings updated')).toBeVisible();

  // one after the other, tokens from the same second would be the same login
  const host = await openApp(browser);
  const guest = await openApp(browser);

  await guest.getByTestId(TestId.SHARED_SERVICES_TOGGLE).click();

  const first = await share(host, 'Minecraft', 25565);
  const second = await share(host, 'Our notes', 5000);

  await expect(guest.getByText('Minecraft', { exact: true })).toBeVisible();
  await guest.evaluate(
    (ids) => {
      const { fakeApp } = window as unknown as TAppWindow;

      fakeApp.setConnections?.(
        ids.map((serviceId, index) => ({
          serviceId,
          address: `127.0.0.${index + 2}`
        }))
      );
    },
    [first?.id ?? '', second?.id ?? '']
  );

  const address = guest.getByText('127.0.0.2:25565', { exact: true });
  const copy = guest.getByRole('button', { name: 'Copy 127.0.0.2:25565' });

  await expect(address).toBeVisible();
  await expect(guest.getByText('Additional ports').first()).toBeVisible();
  await expect(guest.locator('canvas')).toHaveCount(2);
  await guest.getByRole('button', { name: 'Details of Minecraft' }).click();

  // the address stays, the rest is gone
  await expect(address).toBeVisible();
  await expect(copy).toHaveCount(0);
  await expect(guest.locator('canvas')).toHaveCount(1);

  // also after looking at something else
  await guest.getByTestId(TestId.SHARED_SERVICES_TOGGLE).click();
  await guest.getByTestId(TestId.SHARED_SERVICES_TOGGLE).click();
  await expect(guest.locator('canvas')).toHaveCount(1);
  await guest.getByRole('button', { name: 'Details of Minecraft' }).click();
  await expect(copy).toBeVisible();

  await host.getByTestId(TestId.SHARED_SERVICES_TOGGLE).click();
  await expect(host.getByText('You are sharing')).toBeVisible();
  await expect(host.getByText('Waiting for players').first()).toBeVisible();

  const setRoute = (
    isOtherWilling: boolean,
    status: 'off' | 'connecting' | 'active'
  ) =>
    guest.evaluate(
      ([serviceId, isWilling, nextStatus]) => {
        const { fakeApp } = window as unknown as TAppWindow;

        fakeApp.setConnections?.([
          {
            serviceId,
            address: '127.0.0.2',
            pingMs: 21,
            direct: {
              isWanted: nextStatus !== 'off',
              isOtherWilling: isWilling,
              status: nextStatus
            }
          }
        ]);
      },
      [first?.id ?? '', isOtherWilling, status] as const
    );
  const direct = guest.getByRole('button', { name: /^Direct (Can|Test)/ });
  const server = guest.getByRole('button', { name: 'Through the server' });

  // only with the consent of the person sharing
  await setRoute(false, 'off');
  await expect(guest.getByText('Encrypted, 21 ms')).toBeVisible();
  await expect(direct).toBeDisabled();
  await setRoute(true, 'off');
  await direct.click();
  await setRoute(true, 'connecting');
  await expect(guest.getByText('Connecting directly.')).toBeVisible();
  await setRoute(true, 'active');
  await expect(direct).toHaveAttribute('aria-pressed', 'true');
  await expect(
    guest.getByText('could find out your IP address, and you', {
      exact: false
    })
  ).toBeVisible();
  await server.click();

  const changes = await guest.evaluate(() => {
    const { fakeApp } = window as unknown as TAppWindow;

    return fakeApp.changes.map(({ isOn }) => isOn);
  });

  expect(changes).toEqual([true, false]);

  await host.evaluate((serviceId) => {
    const { fakeApp } = window as unknown as TAppWindow;

    fakeApp.setOwn?.([{ serviceId, isDirectAllowed: true, directUserIds: [] }]);
  }, first?.id ?? '');

  const ownServer = host.getByRole('button', { name: 'Through the server' });
  const ownDirect = host.getByRole('button', { name: /^Direct Can/ });

  await expect(ownDirect.first()).toHaveAttribute('aria-pressed', 'true');
  await ownServer.first().click();
  await ownDirect.first().click();

  const ownChanges = await host.evaluate(() => {
    const { fakeApp } = window as unknown as TAppWindow;

    return fakeApp.changes.map(({ isOn }) => isOn);
  });

  expect(ownChanges).toEqual([false, true]);
});
