import type { Page } from '@playwright/test';
import { TestId } from '@sharkord/shared';
import { expect, loginAs, test } from './fixtures';

const memberStatus = (page: Page) =>
  page
    .getByTestId(TestId.MEMBER_ITEM)
    .filter({ hasText: 'User E' })
    .getByTestId(TestId.USER_STATUS);

test('an invisible user looks offline to others until they turn it off', async ({
  browser
}) => {
  const open = async (identity: string) => {
    const context = await browser.newContext({ locale: 'en-US' });
    const page = await context.newPage();

    await loginAs(page, identity, 'password123');

    return page;
  };

  // one after the other, somebody who joins at the same moment can be missed
  const hidden = await open('usere');

  await expect(memberStatus(hidden)).toHaveAttribute('data-status', 'online');

  const other = await open('testuser');

  await expect(memberStatus(other)).toHaveAttribute('data-status', 'online');

  const ownName = hidden.getByTestId(TestId.MEMBER_ITEM).filter({
    hasText: 'User E'
  });
  const invisible = hidden.getByRole('switch', { name: 'Invisible' });

  await ownName.click();
  await invisible.click();

  await expect(memberStatus(other)).toHaveAttribute('data-status', 'offline');
  await expect(invisible).toBeChecked();

  // it is kept for the next visit
  await hidden.reload();
  await loginAs(hidden, 'usere', 'password123');
  await expect(hidden.getByText('Invisible', { exact: true })).toBeVisible();
  await expect(memberStatus(other)).toHaveAttribute('data-status', 'offline');

  await ownName.click();
  await invisible.click();
  await expect(memberStatus(other)).toHaveAttribute('data-status', 'online');
});
