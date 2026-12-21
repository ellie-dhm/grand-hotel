import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * The whole booking journey in a real browser against the real API and database:
 *
 *   guest A signs up -> searches -> opens a room -> books it -> sees it in My bookings
 *   guest B tries the same room and dates -> is told it is taken (no double booking)
 *   guest A cancels -> guest B can now book those dates
 *
 * Dates are random and far in the future so repeated runs do not collide.
 */

const iso = (daysFromNow: number) => new Date(Date.now() + daysFromNow * 86_400_000).toISOString().slice(0, 10);

async function signUp(page: Page, name: string) {
  const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  await page.goto('/signup');
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Passw0rd1');
  await page.getByLabel('Confirm password').fill('Passw0rd1');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible(); // signed in
}

async function newGuest(browser: Browser, name: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signUp(page, name);
  return page;
}

test('guest books a room, a second guest is blocked, cancelling frees the room', async ({ page, browser }) => {
  const start = 120 + Math.floor(Math.random() * 400);
  const checkIn = iso(start);
  const checkOut = iso(start + 2);

  // ---- guest A: sign up and search -----------------------------------------
  await signUp(page, 'Alice Tester');
  await page.goto('/');
  await page.getByLabel('Check-in').fill(checkIn);
  await page.getByLabel('Check-out').fill(checkOut);
  await page.getByRole('button', { name: /search rooms/i }).click();
  await expect(page.getByText(/free for 2 nights/)).toBeVisible();

  // ---- open the first room and check the price ------------------------------
  const firstRoom = page.locator('ul a[href^="/rooms/"]').first();
  const roomName = (await firstRoom.getByRole('heading').innerText()).trim();
  await firstRoom.click();
  await expect(page.getByRole('heading', { level: 1, name: roomName })).toBeVisible();
  await expect(page.getByText('Total')).toBeVisible();
  await expect(page.getByText(/Tax \(/)).toBeVisible();
  const detailsUrl = page.url();

  // ---- review and confirm -----------------------------------------------------
  await page.getByRole('link', { name: 'Continue to booking' }).click();
  await expect(page.getByRole('heading', { name: 'Review and confirm' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm booking' }).click();

  // ---- it appears in My bookings ------------------------------------------------
  await expect(page.getByRole('heading', { name: 'My bookings' })).toBeVisible();
  const card = page.getByRole('article').filter({ hasText: roomName });
  await expect(card).toBeVisible();
  await expect(card.getByText('Confirmed')).toBeVisible();

  // ---- guest B cannot book the same room for the same dates ---------------------
  const guestB = await newGuest(browser, 'Bob Tester');
  await guestB.goto(detailsUrl);
  await expect(guestB.getByText(/already booked for some of those nights/)).toBeVisible();
  await expect(guestB.getByRole('button', { name: 'Continue to booking' })).toBeDisabled();

  // ---- guest A cancels; the room is released ------------------------------------
  await card.getByRole('button', { name: 'Cancel booking' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel booking' }).click();
  await expect(page.getByText(/cancelled\. The room has been released/)).toBeVisible();
  await page.getByRole('tab', { name: /Cancelled/ }).click();
  await expect(page.getByRole('article').filter({ hasText: roomName })).toBeVisible();

  // ---- guest B can now book those dates ---------------------------------------------
  await guestB.reload();
  await expect(guestB.getByRole('link', { name: 'Continue to booking' })).toBeVisible();
  await guestB.context().close();
});
