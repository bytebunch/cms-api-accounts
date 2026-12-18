import { randomBytes } from 'node:crypto'
import { createTestKernel, TEST_ORIGIN, type TestKernel } from '@otwdesign/testing'
import { sql } from 'drizzle-orm'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import admin from '../src/admin'
import plugin from '../src/index'
import type { LastCheck } from '../src/store'
import { fakeApi, reply, type Route } from './fake-api'

const CLAUDE = 'https://api.anthropic.com/v1/organizations'
const KEY = 'sk-ant-admin01-secret-key-0000-wxyz'
const KEYRING = `v1:${randomBytes(32).toString('base64')}`
const ROUTES: Record<string, Route> = {
  [`GET ${CLAUDE}/me`]: { id: 'org-1', name: 'Acme' },
  [`GET ${CLAUDE}/users`]: { data: [], has_more: false },
}
const EXAMPLE = 'GET https://api.example.com/v1/account'

let open: TestKernel[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(open.map((harness) => harness.close()))
  open = []
})

/** A site with the plugin, the outside world answered by the stand-in. */
async function boot({
  keyring = KEYRING as string | null,
  routes = ROUTES,
}: { keyring?: string | null; routes?: Record<string, Route> } = {}) {
  vi.stubEnv('API_ACCOUNTS_ENCRYPTION_KEYS', keyring ?? '')
  const api = fakeApi(routes)
  const harness = await createTestKernel({
    plugins: [plugin],
    admin: [admin],
    fetch: api.fetch as typeof fetch,
    // Every name is a public address, except those of a network of the site's own.
    lookup: async (host) => (host.endsWith('.internal') ? ['10.0.0.5'] : ['93.184.216.34']),
  })
  open.push(harness)
  const administrator = await harness.signIn('administrator')
  const kernel = harness.kernel
  const act = async (name: string, form: Record<string, string> = {}, who = administrator) => {
    const response = await harness.request('POST', kernel.actionUrl('api-accounts', name), {
      form,
      cookie: who.cookie,
    })
    if (response.status !== 303 && response.status !== 302)
      return { status: response.status, path: '', kind: undefined, message: '' }
    const url = new URL(response.headers.get('location') ?? '', TEST_ORIGIN)
    const flash = kernel.readFlash(url.searchParams.get('flash') ?? undefined)
    return {
      status: response.status,
      path: url.pathname,
      kind: flash?.kind,
      message: flash?.message ?? '',
    }
  }
  const page = async (
    path = '/admin/api-accounts',
    query: Record<string, string> = {},
    who = administrator,
  ) => kernel.resolveAdminPage(path, query, who.user)
  const data = async <
    T = {
      last: LastCheck | null
      keyring: { kind: string }
      recipes: { id: string; name: string }[]
    },
  >(
    path?: string,
    query?: Record<string, string>,
  ) => {
    const found = await page(path, query)
    if (found.kind !== 'page') throw new Error(`The page answered ${found.kind}`)
    return (found.props as { data: T }).data
  }
  const html = async (path?: string, query?: Record<string, string>) => {
    const found = await page(path, query)
    if (found.kind !== 'page') throw new Error(`The page answered ${found.kind}`)
    return renderToStaticMarkup(createElement(found.Component as never, found.props as never))
  }
  const row = async () =>
    (
      (await harness.db.execute(sql`SELECT * FROM api_accounts_last`)) as unknown as {
        rows: Record<string, unknown>[]
      }
    ).rows[0]
  return { harness, kernel, api, administrator, act, page, data, html, row }
}

describe('checking a key', () => {
  it('shows the account, keeps the key sealed, and shows only its last four characters', async () => {
    const site = await boot()
    const done = await site.act('check', { service: 'claude', key: `  ${KEY} ` })
    expect(done).toMatchObject({
      path: '/admin/api-accounts',
      kind: 'notice',
      message: 'Claude (Anthropic) checked.',
    })
    expect(site.api.calls[0]!.headers['x-api-key']).toBe(KEY)

    const saved = await site.row()
    expect(saved).toMatchObject({ service: 'claude', key_hint: '…wxyz', error: null })
    expect(String(saved!.sealed_key)).toMatch(/^v1:/)
    expect(JSON.stringify(saved)).not.toContain(KEY)

    const shown = await site.data()
    expect(shown.last).toMatchObject({
      label: 'Claude (Anthropic)',
      keyHint: '…wxyz',
      keySaved: true,
    })
    expect(shown.last!.card!.sections.account.items[0]).toEqual({
      label: 'Organization',
      value: 'Acme',
    })
    expect(JSON.stringify(shown)).not.toContain(KEY)
    const page = await site.html()
    expect(page).not.toContain(KEY)
    expect(page).toContain('…wxyz')
    expect(page).toContain('Acme')
    expect(page).toMatch(/>Refresh<\/button>/)
  })

  it('the screens: one element to each id, and the services a plain select until scripts run', async () => {
    const site = await boot()
    await site.act('check', { service: 'claude', key: KEY })
    for (const html of [
      await site.html(),
      await site.html('/admin/api-accounts/custom'),
      await site.html('/admin/api-accounts/custom', { new: '1' }),
    ]) {
      const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id)
      expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([])
    }
    const page = await site.html()
    expect(page).toMatch(/<select id="api-accounts-service" name="service">/)
    expect(page).toContain('<optgroup label="AI"><option value="claude" selected="">')
    // The search box comes with its script, in the browser only.
    expect(page).not.toContain('class="api-accounts-search"')
  })

  it('Refresh asks again with the kept key; Forget deletes it and the result', async () => {
    const site = await boot()
    await site.act('check', { service: 'claude', key: KEY })
    const before = site.api.calls.length
    const refreshed = await site.act('refresh')
    expect(refreshed).toMatchObject({ kind: 'notice', message: 'Claude (Anthropic) checked.' })
    expect(site.api.calls.length).toBeGreaterThan(before)
    expect(site.api.calls.at(-1)!.headers['x-api-key']).toBe(KEY)

    expect(await site.act('forget')).toMatchObject({
      kind: 'notice',
      message: 'The key and the last result were deleted.',
    })
    expect(await site.row()).toBeUndefined()
    expect((await site.data()).last).toBeNull()
    expect(await site.act('refresh')).toMatchObject({
      kind: 'error',
      message: 'No key is kept: check again with the key.',
    })
  })

  it('the last check replaces the one before: one key kept, whatever the service', async () => {
    const site = await boot({
      routes: { ...ROUTES, 'GET https://api.replicate.com/v1/account': { username: 'ann' } },
    })
    await site.act('check', { service: 'claude', key: KEY })
    await site.act('check', { service: 'replicate', key: 'r8_other_key_1234' })
    const rows = (await site.harness.db.execute(
      sql`SELECT service, key_hint FROM api_accounts_last`,
    )) as unknown as {
      rows: unknown[]
    }
    expect(rows.rows).toEqual([{ service: 'replicate', key_hint: '…1234' }])
  })

  it('a refused key isn’t kept, and the refusal is shown', async () => {
    const site = await boot({ routes: { [`GET ${CLAUDE}/me`]: reply(401) } })
    expect(await site.act('check', { service: 'claude', key: KEY })).toMatchObject({
      kind: 'error',
      message: 'The service refused this key.',
    })
    expect(await site.row()).toMatchObject({
      sealed_key: null,
      error: 'The service refused this key.',
      card: null,
    })
    const page = await site.html()
    expect(page).toContain('The service refused this key.')
    expect(page).not.toMatch(/>Refresh<\/button>/)
  })

  it('what’s missing or wrong is refused before anything is asked', async () => {
    const site = await boot()
    expect((await site.act('check', { service: 'nope', key: KEY })).message).toBe(
      'Choose a service.',
    )
    expect((await site.act('check', { service: 'claude', key: '' })).message).toBe('Enter the key.')
    expect((await site.act('check', { service: 'twilio', key: 'token-0000' })).message).toBe(
      'Enter the Account SID.',
    )
    expect(
      (await site.act('check', { service: 'mailgun', key: 'k-0000', region: 'asia' })).message,
    ).toBe('That Region doesn’t look right.')
    expect(site.api.calls).toEqual([])
    expect(await site.row()).toBeUndefined()
  })

  it('twenty checks an hour for each administrator', async () => {
    const site = await boot()
    for (let index = 0; index < 20; index++) {
      expect((await site.act('check', { service: 'claude', key: KEY })).kind).toBe('notice')
    }
    expect(await site.act('check', { service: 'claude', key: KEY })).toMatchObject({
      kind: 'error',
      message: 'That’s 20 checks this hour: try again later.',
    })
    expect(await site.act('refresh')).toMatchObject({ kind: 'error' })
    const other = await site.harness.signIn('administrator')
    expect((await site.act('check', { service: 'claude', key: KEY }, other)).kind).toBe('notice')
  })
})

describe('without the encryption keys', () => {
  it('keeps the result but not the key, and says how to set them', async () => {
    const site = await boot({ keyring: null })
    const done = await site.act('check', { service: 'claude', key: KEY })
    expect(done.message).toBe(
      'Claude (Anthropic) checked. The key wasn’t kept, so Refresh will ask for it again: see the note on this page.',
    )
    expect(await site.row()).toMatchObject({ sealed_key: null, key_hint: '…wxyz' })
    expect((await site.data()).keyring).toEqual({ kind: 'missing' })
    const page = await site.html()
    expect(page).toContain('API_ACCOUNTS_ENCRYPTION_KEYS')
    expect(page).toContain('openssl rand -base64 32')
    expect(page).not.toMatch(/>Refresh<\/button>/)
    expect(await site.act('refresh')).toMatchObject({
      message: 'No key is kept: check again with the key.',
    })
  })

  it('set wrong: the same, what’s wrong is said, and the log has it', async () => {
    const site = await boot({ keyring: `v1:${randomBytes(8).toString('base64')}` })
    await site.act('check', { service: 'claude', key: KEY })
    expect(await site.row()).toMatchObject({ sealed_key: null })
    const shown = await site.data()
    expect(shown.keyring).toEqual({
      kind: 'invalid',
      problem:
        'API_ACCOUNTS_ENCRYPTION_KEYS v1 is 8 bytes; it must be 32 (openssl rand -base64 32)',
    })
    expect(
      site.harness.logger.entries.some((entry) =>
        entry.message.includes('encryption keys are set wrong'),
      ),
    ).toBe(true)
  })

  it('a key kept under keys since replaced can’t be opened, and says what to do', async () => {
    const site = await boot()
    await site.act('check', { service: 'claude', key: KEY })
    vi.stubEnv('API_ACCOUNTS_ENCRYPTION_KEYS', `v2:${randomBytes(32).toString('base64')}`)
    expect(await site.act('refresh')).toMatchObject({
      kind: 'error',
      message:
        'The kept key can’t be opened with the encryption keys set now: check again with the key.',
    })
  })
})

describe('who may', () => {
  it('administrators only: an editor can’t check, refresh, forget, see or change custom services', async () => {
    const site = await boot()
    const editor = await site.harness.signIn('editor')
    for (const action of ['check', 'refresh', 'forget', 'save-recipe', 'delete-recipe']) {
      expect((await site.act(action, { service: 'claude', key: KEY }, editor)).status, action).toBe(
        403,
      )
    }
    expect((await site.page('/admin/api-accounts', {}, editor)).kind).not.toBe('page')
    expect((await site.page('/admin/api-accounts/custom', {}, editor)).kind).not.toBe('page')
    expect(site.api.calls).toEqual([])
  })

  it('the page sits under Tools for administrators', async () => {
    const site = await boot()
    const menu = site.kernel.adminMenu(site.administrator.user)
    expect(JSON.stringify(menu)).toContain('/admin/api-accounts')
  })
})

describe('custom services', () => {
  const RECIPE_FORM = {
    name: 'Example',
    authType: 'header',
    authHeader: 'x-api-key',
    url0: 'https://api.example.com/v1/account',
    fields0: 'balance | Credits | data.credits',
  }
  const recipes = async (site: Awaited<ReturnType<typeof boot>>) =>
    (
      await site.data<{ recipes: { id: string; name: string; hosts: string[] }[] }>(
        '/admin/api-accounts/custom',
      )
    ).recipes

  it('are added, offered on the check form, checked, edited and deleted', async () => {
    const site = await boot({ routes: { [EXAMPLE]: { data: { credits: 12 } } } })
    expect(await site.act('save-recipe', RECIPE_FORM)).toMatchObject({
      path: '/admin/api-accounts/custom',
      kind: 'notice',
      message: 'Example saved.',
    })
    const [recipe] = await recipes(site)
    expect(recipe).toMatchObject({ name: 'Example', hosts: ['api.example.com'] })
    expect((await site.data()).recipes).toEqual([{ id: `custom:${recipe!.id}`, name: 'Example' }])

    await site.act('check', { service: `custom:${recipe!.id}`, key: 'custom-key-0000' })
    expect(site.api.calls.at(-1)!.headers['x-api-key']).toBe('custom-key-0000')
    expect((await site.data()).last!.card!.sections.balance.items).toEqual([
      { label: 'Credits', value: '12' },
    ])
    expect((await site.row())!.sealed_key).not.toBeNull()

    // Changed, it could send the kept key elsewhere: the key goes, the result stays.
    expect(
      await site.act('save-recipe', { ...RECIPE_FORM, id: recipe!.id, name: 'Example 2' }),
    ).toMatchObject({
      message: 'Example 2 saved.',
    })
    expect(await site.row()).toMatchObject({ sealed_key: null })
    expect((await site.data()).last!.card).not.toBeNull()

    const editing = await site.html('/admin/api-accounts/custom', { edit: recipe!.id })
    expect(editing).toContain('balance | Credits | data.credits')

    expect(await site.act('delete-recipe', { id: recipe!.id })).toMatchObject({
      message: 'Example 2 deleted.',
    })
    expect(await recipes(site)).toEqual([])
    expect(await site.act('check', { service: `custom:${recipe!.id}`, key: 'k-1' })).toMatchObject({
      message: 'That custom service no longer exists.',
    })
  })

  it('a recipe that breaks a rule is refused in words, and nothing is saved', async () => {
    const site = await boot()
    expect(
      await site.act('save-recipe', { ...RECIPE_FORM, url0: 'http://api.example.com/' }),
    ).toMatchObject({
      kind: 'error',
      message: 'Request 1’s address must start with https://.',
    })
    expect(
      await site.act('save-recipe', { ...RECIPE_FORM, id: '0f8fad5b-d9cb-469f-a165-70867728950e' }),
    ).toMatchObject({
      message: 'That custom service no longer exists.',
    })
    expect(await recipes(site)).toEqual([])
  })

  it('twenty at most', async () => {
    const site = await boot()
    for (let index = 0; index < 20; index++) {
      expect(
        (await site.act('save-recipe', { ...RECIPE_FORM, name: `Service ${index}` })).kind,
      ).toBe('notice')
    }
    expect(await site.act('save-recipe', RECIPE_FORM)).toMatchObject({
      kind: 'error',
      message: 'There can be 20 custom services at most.',
    })
    expect(await site.html('/admin/api-accounts/custom')).toContain(
      'There can be 20 custom services at most.',
    )
  })

  it('one that leads to the site’s own network is refused by the guarded fetch, not asked', async () => {
    const site = await boot()
    await site.act('save-recipe', { ...RECIPE_FORM, url0: 'https://billing.internal/v1/account' })
    const [recipe] = await recipes(site)
    await site.act('check', { service: `custom:${recipe!.id}`, key: 'custom-key-0000' })
    const balance = (await site.data()).last!.card!.sections.balance
    expect(balance.items).toEqual([])
    expect(balance.note).toBeTruthy()
    expect(site.api.calls).toEqual([])
  })
})

describe('uninstalling', () => {
  it('drops the plugin’s tables', async () => {
    const site = await boot()
    await site.act('check', { service: 'claude', key: KEY })
    await plugin.uninstall!({ db: site.harness.db } as never)
    const left = (await site.harness.db.execute(
      sql`SELECT to_regclass('api_accounts_last') AS last, to_regclass('api_accounts_recipes') AS recipes, to_regclass('api_accounts_checks') AS checks`,
    )) as unknown as { rows: Record<string, unknown>[] }
    expect(left.rows[0]).toEqual({ last: null, recipes: null, checks: null })
  })
})
