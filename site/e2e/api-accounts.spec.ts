import { expect, request, test, type Page } from '@playwright/test'
import { SERVICE_KEY, SERVICE_PORT } from '../playwright.config'

// One site, set up by the first test; the rest build on it, in order: a custom service added,
// a key checked against it, refreshed, a wrong key refused, then everything forgotten.
test.describe.configure({ mode: 'serial' })

const ADMIN = { name: 'Ada Admin', email: 'ada@example.com', password: 'a strong e2e password' }
const SERVICE = `https://localhost:${SERVICE_PORT}`
/** How often the stand-in was asked, read from it (its certificate is this run's own). */
const asked = async () => {
  const context = await request.newContext({ ignoreHTTPSErrors: true })
  try {
    return ((await (await context.get(`${SERVICE}/asked`)).json()) as { asked: number }).asked
  } finally {
    await context.dispose()
  }
}

const notice = (page: Page, message: string | RegExp) =>
  expect(page.getByRole('status').filter({ hasText: message })).toBeVisible()
const alert = (page: Page, message: string | RegExp) =>
  expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible()
/** A row of an admin form table, which is laid out as a table without being one to a reader. */
const row = (page: Page, label: string) =>
  page.locator('tr').filter({ has: page.locator('th', { hasText: new RegExp(`^${label}$`) }) })
const card = (page: Page) => page.locator('#api-accounts-last')

async function signIn(page: Page) {
  await page.goto('/admin')
  if (page.url().includes('/admin/setup')) {
    await page.getByLabel('Name').fill(ADMIN.name)
    await page.getByLabel('Email').fill(ADMIN.email)
    await page.getByLabel('Password').fill(ADMIN.password)
    await page.getByRole('button', { name: 'Create administrator' }).click()
    await notice(page, 'Your site is ready.')
    return
  }
  await page.getByLabel('Email').fill(ADMIN.email)
  await page.getByLabel('Password').fill(ADMIN.password)
  await page.getByRole('button', { name: 'Log In' }).click()
  await expect(page).toHaveURL(/\/admin(\?|$)/)
}

async function check(page: Page, service: string, key: string) {
  await page.goto('/admin/api-accounts')
  await page.getByLabel('Service', { exact: true }).selectOption({ label: service })
  await page.getByLabel('API key or token').fill(key)
  await page.getByRole('button', { name: 'Check', exact: true }).click()
}

test('the screen is under Tools, and shows only the chosen service’s own fields', async ({
  page,
}) => {
  await signIn(page)
  await page.goto('/admin')
  await page.getByRole('link', { name: 'Tools', exact: true }).click()
  await page.getByRole('link', { name: 'API Accounts' }).click()
  await expect(page).toHaveURL('/admin/api-accounts')
  await expect(page.getByRole('heading', { name: 'API Accounts' })).toBeVisible()
  // A keyring is set on this site: no warning about keys not being kept.
  await expect(page.getByText('Keys aren’t kept between checks')).toHaveCount(0)

  const service = page.getByLabel('Service', { exact: true })
  await service.selectOption({ label: 'Twilio' })
  await expect(row(page, 'Account SID')).toBeVisible()
  await expect(row(page, 'Region')).toBeHidden()
  await expect(
    page.getByText('The account’s Auth Token, from the Console’s Account Info.'),
  ).toBeVisible()
  await service.selectOption({ label: 'Mailgun' })
  await expect(row(page, 'Account SID')).toBeHidden()
  await expect(row(page, 'Region')).toBeVisible()
  await service.selectOption({ label: 'Claude (Anthropic)' })
  await expect(row(page, 'Region')).toBeHidden()
  await expect(page.getByText('The account’s Auth Token')).toBeHidden()
})

test('a custom service is added, with the key sent in a header of its own', async ({ page }) => {
  await signIn(page)
  await page.goto('/admin/api-accounts')
  await page.getByRole('link', { name: 'Add a custom service' }).click()
  await page.getByRole('link', { name: 'Add a Custom Service' }).click()
  await page.getByLabel('Name', { exact: true }).fill('E2E Service')
  await page.getByLabel('The key is sent').selectOption('header')
  await expect(row(page, 'User name')).toBeHidden()
  await page.getByLabel('Header name').fill('x-api-key')
  await page.getByLabel('Request 1 address').fill(`${SERVICE}/v1/account`)
  await page
    .getByLabel('Request 1 fields')
    .fill('plan | Plan | data.plan\nbalance | Credits | data.credits')
  await page.getByRole('button', { name: 'Add Custom Service' }).click()
  await notice(page, 'E2E Service saved.')
  await expect(page.getByRole('link', { name: 'E2E Service' })).toBeVisible()
  await expect(page.getByRole('cell', { name: `localhost:${SERVICE_PORT}` })).toBeVisible()
})

test('a key is checked: the card shows, the key never comes back, only its last four', async ({
  page,
}) => {
  await signIn(page)
  await check(page, 'E2E Service', SERVICE_KEY)
  await notice(page, 'E2E Service checked.')
  await expect(card(page).getByRole('heading', { name: 'E2E Service' })).toBeVisible()
  await expect(card(page).getByRole('row', { name: 'Plan Gold' })).toBeVisible()
  await expect(card(page).getByRole('row', { name: 'Credits 42.5' })).toBeVisible()
  await expect(card(page)).toContainText('…1234')
  await expect(card(page)).toContainText('Not available from this service.')
  // Fields not named are never shown.
  await expect(page.locator('body')).not.toContainText('owner@example.com')
  expect(await page.content()).not.toContain(SERVICE_KEY)
  await expect(page.getByLabel('API key or token')).toHaveValue('')
})

test('Refresh asks again with the kept key', async ({ page }) => {
  await signIn(page)
  await page.goto('/admin/api-accounts')
  await expect(card(page)).toContainText('…1234')
  const before = await asked()
  await card(page).getByRole('button', { name: 'Refresh' }).click()
  await notice(page, 'E2E Service checked.')
  await expect(card(page).getByRole('row', { name: 'Credits 42.5' })).toBeVisible()
  expect(await asked()).toBe(before + 1)
})

test('a wrong key is refused, and isn’t kept', async ({ page }) => {
  await signIn(page)
  await check(page, 'E2E Service', 'not-the-right-key-9999')
  await alert(page, 'The service refused this key.')
  await expect(card(page)).toContainText('…9999')
  await expect(card(page).getByRole('button', { name: 'Refresh' })).toHaveCount(0)
})

test('Forget deletes the key and the result', async ({ page }) => {
  await signIn(page)
  await check(page, 'E2E Service', SERVICE_KEY)
  await notice(page, 'E2E Service checked.')
  await card(page).getByRole('button', { name: 'Forget' }).click()
  await notice(page, 'The key and the last result were deleted.')
  await expect(card(page)).toHaveCount(0)
})

test('a custom service can be deleted', async ({ page }) => {
  await signIn(page)
  await page.goto('/admin/api-accounts/custom')
  await page.getByRole('button', { name: 'Delete E2E Service' }).click()
  await notice(page, 'E2E Service deleted.')
  await expect(page.getByText('No custom services yet.')).toBeVisible()
})
