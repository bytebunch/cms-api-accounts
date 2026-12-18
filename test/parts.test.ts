import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { CardBuilder, MAX_ITEMS, MAX_VALUE, NOTES } from '../src/card'
import { cleanKey, cleanValues, scrubbed, targetFor } from '../src/check'
import { cents, count, keyHint, money, monthStart, usedOf, when } from '../src/format'
import { KeyringError, keyringFromEnv, open, parseKeyring, seal } from '../src/keyring'
import { emptyRecipeForm, recipeFormValues, recipeFromForm } from '../src/recipe-form'
import {
  parsePath,
  readPath,
  recipeHeaders,
  RecipeError,
  shown,
  validateRecipe,
  type Recipe,
} from '../src/recipes'
import { check, lines, reply } from './fake-api'

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const keyText = (version = 'v1') => `${version}:${randomBytes(32).toString('base64')}`

describe('values in words', () => {
  it('counts, money in its currency and in cents, used of a limit', () => {
    expect(count('1234567')).toBe('1,234,567')
    expect(count('12 apples')).toBeNull()
    expect(money('12.3')).toBe('$12.30')
    expect(money(0.0042)).toBe('$0.0042')
    expect(money(5, 'eur')).toBe('€5.00')
    expect(money(5, 'XX1')).toBe('5.00 XX1')
    expect(cents('41280.000000')).toBe('$412.80')
    expect(usedOf(12, 100)).toBe('12 of 100 (88 left)')
    expect(usedOf(120, 100)).toBe('120 of 100 (0 left)')
    expect(usedOf(null, 100)).toBe('limit 100')
    expect(usedOf(undefined, undefined)).toBeNull()
  })

  it('times from ISO, RFC 2822, Unix seconds and milliseconds; nothing from anything else', () => {
    expect(when('2026-12-18T10:20:30Z')).toBe('2026-12-18 10:20 UTC')
    expect(when('Thu, 30 Jul 2015 20:00:00 +0000')).toBe('2015-07-30 20:00 UTC')
    expect(when(1798761600)).toBe('2027-01-01 00:00 UTC')
    expect(when(1798761600000)).toBe('2027-01-01 00:00 UTC')
    expect(when('soon')).toBeNull()
    expect(when(0)).toBeNull()
  })

  it('this month starts at UTC midnight on the 1st, whatever the hour', () => {
    expect(monthStart(new Date('2026-12-01T00:00:01Z')).toISOString()).toBe(
      '2026-12-01T00:00:00.000Z',
    )
    expect(monthStart(new Date('2027-01-31T23:59:59Z')).toISOString()).toBe(
      '2027-01-01T00:00:00.000Z',
    )
  })

  it('a key is shown by its last four characters only, a short one not at all', () => {
    expect(keyHint('sk-ant-admin01-abcdefgh-wxyz')).toBe('…wxyz')
    expect(keyHint('short123')).toBe('…')
  })
})

describe('a card', () => {
  it('says why a section is empty: not offered, nothing returned, or the first note given', () => {
    const card = new CardBuilder(['account', 'usage'])
    card.add('account', 'Name', 'Acme')
    card.add('account', 'Empty', '   ')
    card.add('account', 'Missing', null)
    card.note('usage', NOTES.notAllowed)
    card.note('usage', 'a later note')
    const built = card.build('x', 'X')
    expect(built.sections.account).toEqual({
      items: [{ label: 'Name', value: 'Acme' }],
      note: null,
    })
    expect(built.sections.usage.note).toBe(NOTES.notAllowed)
    expect(built.sections.plan.note).toBe(NOTES.notOffered)
    const nothing = new CardBuilder(['plan']).build('x', 'X')
    expect(nothing.sections.plan.note).toBe(NOTES.nothing)
  })

  it('cuts a long list, saying how many more, and long or control-filled values', () => {
    const card = new CardBuilder(['account'])
    card.addList(
      'account',
      Array.from({ length: 40 }, (_, index) => [`Member ${index}`, `m${index}`] as const),
    )
    card.add('account', 'Overflow', 'not added')
    const items = card.build('x', 'X').sections.account.items
    expect(items).toHaveLength(MAX_ITEMS)
    expect(items.at(-1)).toEqual({ label: 'And', value: '16 more' })

    const long = new CardBuilder(['account'])
    long.add('account', 'Long', 'x'.repeat(1000))
    long.add('account', 'Lines', 'a\nb\u0007c')
    const [first, second] = long.build('x', 'X').sections.account.items
    expect(first!.value).toHaveLength(MAX_VALUE)
    expect(first!.value.endsWith('…')).toBe(true)
    expect(second!.value).toBe('a b c')
  })

  it('a list that just fits is shown whole', () => {
    const card = new CardBuilder(['account'])
    card.addList(
      'account',
      Array.from({ length: MAX_ITEMS }, (_, index) => [`M${index}`, 'x'] as const),
    )
    expect(card.build('x', 'X').sections.account.items.at(-1)).toEqual({
      label: `M${MAX_ITEMS - 1}`,
      value: 'x',
    })
  })

  it('never holds the key, wherever a service echoed it', () => {
    const KEY = 'sk-live-echoed-key-0000'
    const card = new CardBuilder(['account'])
    card.add('account', `Key ${KEY}`, `yours: ${KEY}`)
    card.note('account', `bad ${KEY}`)
    const clean = JSON.stringify(scrubbed(card.build('x', 'X'), KEY))
    expect(clean).not.toContain(KEY)
    expect(clean).toContain('[the key]')
  })
})

describe('the form’s input', () => {
  const none = async () => null
  it('a key is one printable line, trimmed', () => {
    expect(cleanKey('  sk-abc-123  ')).toBe('sk-abc-123')
    expect(() => cleanKey('')).toThrow('Enter the key.')
    expect(() => cleanKey('two words')).toThrow('without spaces')
    expect(() => cleanKey('x'.repeat(5000))).toThrow('too long')
    expect(() => cleanKey(42)).toThrow('Enter the key.')
  })

  it('a service’s own fields must look right; others are dropped', async () => {
    const twilio = await targetFor('twilio', none)
    const sid = 'AC' + '0'.repeat(32)
    const form: Record<string, string> = { accountSid: ` ${sid} `, region: 'eu', evil: 'x' }
    expect(cleanValues(twilio, (name) => form[name])).toEqual({ accountSid: sid })
    expect(() => cleanValues(twilio, () => '')).toThrow('Enter the Account SID.')
    expect(() => cleanValues(twilio, () => 'AC123')).toThrow('doesn’t look right')
    const cloudflare = await targetFor('cloudflare', none)
    expect(cleanValues(cloudflare, () => undefined)).toEqual({})
  })

  it('a service that isn’t one, and a custom service that’s gone, are refused', async () => {
    await expect(targetFor('nope', none)).rejects.toThrow('Choose a service.')
    await expect(targetFor(`custom:${ID}`, none)).rejects.toThrow('no longer exists')
    await expect(targetFor('custom:../../etc', none)).rejects.toThrow('no longer exists')
  })
})

describe('the keyring', () => {
  it('seals and opens with the current key, and opens what an older key sealed', () => {
    const older = keyText('v1')
    const sealed = seal(parseKeyring(older), 'sk-secret-key', 'claude')
    expect(sealed).not.toContain('sk-secret-key')
    expect(sealed.startsWith('v1:')).toBe(true)
    const rotated = parseKeyring(`${keyText('v2')},${older}`)
    expect(open(rotated, sealed, 'claude')).toEqual({ plaintext: 'sk-secret-key', version: 'v1' })
    expect(seal(rotated, 'x', 'claude').startsWith('v2:')).toBe(true)
  })

  it('won’t open a key moved to another service, changed, or sealed by a key now gone', () => {
    const ring = parseKeyring(keyText())
    const sealed = seal(ring, 'sk-secret-key', 'claude')
    expect(() => open(ring, sealed, 'openai')).toThrow(KeyringError)
    const parts = sealed.split(':')
    parts[3] = Buffer.from('tampered').toString('base64')
    expect(() => open(ring, parts.join(':'), 'claude')).toThrow('damaged')
    expect(() => open(parseKeyring(keyText('v9')), sealed, 'claude')).toThrow('has no key v1')
  })

  it('reads the variable: unset or blank is none, set wrong says what’s wrong without the key', () => {
    expect(keyringFromEnv({})).toBeNull()
    expect(keyringFromEnv({ API_ACCOUNTS_ENCRYPTION_KEYS: '  ' })).toBeNull()
    expect(keyringFromEnv({ API_ACCOUNTS_ENCRYPTION_KEYS: keyText() })?.current).toBe('v1')
    const short = `v1:${randomBytes(16).toString('base64')}`
    expect(() => keyringFromEnv({ API_ACCOUNTS_ENCRYPTION_KEYS: short })).toThrow(
      'API_ACCOUNTS_ENCRYPTION_KEYS v1 is 16 bytes; it must be 32',
    )
    expect(() => keyringFromEnv({ API_ACCOUNTS_ENCRYPTION_KEYS: 'nokeyhere' })).toThrow(
      'needs a version',
    )
    const twice = keyText('v1')
    expect(() => parseKeyring(`${twice},${twice}`)).toThrow('version v1 twice')
  })
})

const RECIPE = {
  name: 'Example',
  auth: { type: 'header', name: 'x-api-key' },
  headers: [{ name: 'api-version', value: '2026-01-01' }],
  requests: [
    {
      url: 'https://api.example.com/v1/account',
      fields: [
        { label: 'Credits', path: 'data.credits', section: 'balance' },
        { label: 'First plan', path: 'plans[0].name', section: 'plan' },
      ],
    },
  ],
}

describe('a custom service’s rules', () => {
  it('takes a good recipe as written', () => {
    expect(validateRecipe(RECIPE, ID)).toEqual({ ...RECIPE, id: ID })
  })

  it.each([
    [
      'an http address',
      { requests: [{ ...RECIPE.requests[0], url: 'http://api.example.com/' }] },
      'must start with https://',
    ],
    [
      'a password in the address',
      { requests: [{ ...RECIPE.requests[0], url: 'https://u:p@api.example.com/' }] },
      'user name or password',
    ],
    ['no requests', { requests: [] }, 'at least one request'],
    ['six requests', { requests: Array(6).fill(RECIPE.requests[0]) }, 'At most 5 requests'],
    ['a reserved header', { headers: [{ name: 'Host', value: 'x' }] }, 'can be used'],
    [
      'a header with a line break',
      { headers: [{ name: 'x-a', value: 'a\r\nx-b: c' }] },
      'one line',
    ],
    [
      'the key header twice',
      { headers: [{ name: 'X-API-Key', value: 'x' }] },
      'the one the key is sent in',
    ],
    ['a bad header name', { auth: { type: 'header', name: 'x key' } }, 'can be used'],
    ['no way to send the key', { auth: { type: 'query' } }, 'Choose how the key is sent'],
    [
      'a field without a section',
      { requests: [{ url: 'https://a.example/', fields: [{ label: 'A', path: 'a' }] }] },
      'choose its section',
    ],
    [
      'a bad path',
      {
        requests: [
          { url: 'https://a.example/', fields: [{ label: 'A', path: 'a..b', section: 'plan' }] },
        ],
      },
      'isn’t a path',
    ],
    ['a name too long', { name: 'n'.repeat(81) }, 'longer than 80'],
    ['a control character', { name: 'a\u0000b' }, 'can’t be used'],
  ])('refuses %s', (_what, change, message) => {
    expect(() => validateRecipe({ ...RECIPE, ...change }, ID)).toThrow(message)
  })

  it('reads paths of keys and indexes, and only an answer’s own properties', () => {
    expect(parsePath('items[0][2].used')).toEqual(['items', 0, 2, 'used'])
    const json = JSON.parse('{"data":{"credits":5,"list":[1,2]},"__proto__":{"x":1}}')
    expect(readPath(json, 'data.credits')).toBe(5)
    expect(readPath(json, 'data.list[1]')).toBe(2)
    expect(readPath(json, 'data.list[9]')).toBeUndefined()
    expect(readPath(json, 'data.credits.more')).toBeUndefined()
    expect(readPath({}, 'constructor')).toBeUndefined()
    expect(readPath({}, 'toString')).toBeUndefined()
    expect(readPath([1], 'length')).toBeUndefined()
  })

  it('shows numbers grouped, lists by their length, objects as JSON', () => {
    expect(shown(1234567)).toBe('1,234,567')
    expect(shown(0.125)).toBe('0.125')
    expect(shown(true)).toBe('Yes')
    expect(shown([1, 2, 3])).toBe('3 items')
    expect(shown({ a: 1 })).toBe('{"a":1}')
    expect(shown(null)).toBeNull()
  })

  it('sends the key as chosen, after the recipe’s own headers', () => {
    const recipe = validateRecipe(RECIPE, ID)
    expect(recipeHeaders(recipe, 'k-1')).toEqual({
      'api-version': '2026-01-01',
      'x-api-key': 'k-1',
    })
    const basic = (user: string) =>
      recipeHeaders({ ...recipe, auth: { type: 'basic', user } }, 'k-1').authorization
    expect(basic('api')).toBe(`Basic ${Buffer.from('api:k-1').toString('base64')}`)
    expect(basic('')).toBe(`Basic ${Buffer.from('k-1:').toString('base64')}`)
    expect(recipeHeaders({ ...recipe, auth: { type: 'bearer' } }, 'k-1').authorization).toBe(
      'Bearer k-1',
    )
  })

  it('runs: each request’s fields into their sections, a refused key ends it', async () => {
    const recipe = validateRecipe(RECIPE, ID) as Recipe
    const done = await check(
      `custom:${ID}`,
      'custom-key-0000',
      {
        'GET https://api.example.com/v1/account': {
          data: { credits: 1500.5 },
          plans: [{ name: 'Gold' }],
          secret: 'not shown',
        },
      },
      { recipe },
    )
    expect(lines(done, 'balance')).toEqual(['Credits: 1,500.5'])
    expect(lines(done, 'plan')).toEqual(['First plan: Gold'])
    expect(lines(done, 'account')).toEqual(['(Not available from this service.)'])
    expect(JSON.stringify(done.card)).not.toContain('not shown')
    expect(done.calls[0]!.headers['x-api-key']).toBe('custom-key-0000')

    const refused = await check(
      `custom:${ID}`,
      'custom-key-0000',
      { 'GET https://api.example.com/v1/account': reply(401) },
      { recipe },
    )
    expect(refused.refused).toBe(true)
  })
})

describe('the custom-service form', () => {
  const form = (values: Record<string, string>) => {
    const data = new FormData()
    for (const [name, value] of Object.entries(values)) data.set(name, value)
    return data
  }

  it('reads headers and fields line by line, and writes them back the same way', () => {
    const recipe = recipeFromForm(
      form({
        name: 'Example',
        authType: 'header',
        authHeader: 'x-api-key',
        headers: 'api-version: 2026-01-01\n\n',
        url0: 'https://api.example.com/v1/account',
        fields0: 'balance | Credits | data.credits\r\nPLAN | First plan | plans[0].name',
        url3: '',
        fields3: '',
      }),
      ID,
    )
    expect(recipe).toEqual({ ...RECIPE, id: ID })
    const values = recipeFormValues(recipe)
    expect(values.headers).toBe('api-version: 2026-01-01')
    expect(values.requests[0]).toEqual({
      url: 'https://api.example.com/v1/account',
      fields: 'balance | Credits | data.credits\nplan | First plan | plans[0].name',
    })
    expect(values.requests).toHaveLength(5)
    expect(emptyRecipeForm().authType).toBe('bearer')
  })

  it('says which line is wrong', () => {
    const base = { name: 'X', authType: 'bearer', url0: 'https://a.example/' }
    expect(() => recipeFromForm(form({ ...base, fields0: 'balance | Only two' }), ID)).toThrow(
      'Request 1, fields line 1: write it as section | label | path.',
    )
    expect(() => recipeFromForm(form({ ...base, fields0: 'money | A | a' }), ID)).toThrow(
      'the section is one of account, plan, usage, limits, balance',
    )
    expect(() =>
      recipeFromForm(form({ ...base, fields0: 'plan | A | a', headers: 'no colon' }), ID),
    ).toThrow('Other headers, line 1')
    expect(() => recipeFromForm(form({ ...base, fields0: 'plan | A | a' }), ID)).not.toThrow()
    expect(() => recipeFromForm(form({ name: 'X', authType: 'bearer' }), ID)).toThrow(RecipeError)
  })
})
