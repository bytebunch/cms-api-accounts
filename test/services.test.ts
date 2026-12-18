import { createMemoryLogger } from '@otwdesign/testing'
import { describe, expect, it } from 'vitest'
import { runCheck } from '../src/check'
import { ANSWER_MAX_BYTES } from '../src/http'
import { SERVICES } from '../src/services'
import { check, fakeApi, lines, never, reply, tooLarge, type Call } from './fake-api'

const CLAUDE = 'https://api.anthropic.com/v1/organizations'
const OPENAI = 'https://api.openai.com/v1/organization'

describe('Claude', () => {
  const ORDINARY = 'sk-ant-api03-ordinary-0000-abcd'
  const ADMIN = 'sk-ant-admin01-admin-key-9999-wxyz'
  const me = { [`GET ${CLAUDE}/me`]: { id: 'org-1', name: 'Acme', type: 'organization' } }

  it('an ordinary key: the organization, and that the rest needs an Admin key', async () => {
    const done = await check('claude', ORDINARY, me)
    expect(lines(done, 'account')).toEqual(['Organization: Acme', 'Organization ID: org-1'])
    expect(lines(done, 'usage')).toEqual(['(Needs an Admin API key (sk-ant-admin…).)'])
    expect(lines(done, 'balance')).toEqual(['(Not available from this service.)'])
    expect(done.calls).toHaveLength(1)
    expect(done.calls[0]!.headers['x-api-key']).toBe(ORDINARY)
    expect(done.calls[0]!.headers['anthropic-version']).toBe('2026-10-21')
  })

  it('an Admin key: admins but no other member’s email, this month by model, and the limits', async () => {
    const done = await check('claude', ADMIN, {
      ...me,
      [`GET ${CLAUDE}/users`]: {
        data: [
          { id: 'u1', name: 'Ann Admin', email: 'ann@acme.test', role: 'admin' },
          { id: 'u2', name: 'Dev Dan', email: 'dan@acme.test', role: 'developer' },
          { id: 'u3', name: 'Bill', email: 'bill@acme.test', role: 'billing' },
        ],
        has_more: false,
      },
      [`GET ${CLAUDE}/analytics/usage`]: {
        data: [
          {
            group: { model: 'claude-opus-5-5' },
            usage: {
              uncached_input_tokens: 1284500,
              cache_read_input_tokens: 3200000,
              output_tokens: 891000,
              requests: 4210,
            },
          },
        ],
        has_more: false,
        data_refreshed_at: '2026-12-18T06:02:11Z',
      },
      [`GET ${CLAUDE}/analytics/cost`]: {
        data: [
          {
            group: { model: 'claude-opus-5-5' },
            cost: { currency: 'USD', amount: '41280.000000' },
          },
          { group: { model: 'claude-opus-5-5' }, cost: { currency: 'USD', amount: '720.000000' } },
          { group: { model: 'claude-haiku-5-5' }, cost: { currency: 'USD', amount: '150.500000' } },
        ],
      },
      [`GET ${CLAUDE}/rate_limits`]: {
        data: [
          {
            group: { type: 'model_group', display_name: 'Claude Opus 5.5' },
            limits: [
              { type: 'requests_per_minute', value: 4000 },
              { type: 'output_tokens_per_minute', value: 800000 },
            ],
          },
        ],
      },
    })
    expect(lines(done, 'account')).toEqual([
      'Organization: Acme',
      'Organization ID: org-1',
      'Members: 3',
      'Admin: Ann Admin <ann@acme.test>',
    ])
    expect(JSON.stringify(done.card)).not.toMatch(/dan@acme|bill@acme/)
    expect(lines(done, 'usage')).toEqual([
      'claude-opus-5-5: 4,484,500 in, 891,000 out, 4,210 requests',
      'Data complete up to: 2026-12-18 06:02',
      'Cost this month: $421.51',
      'Cost · claude-opus-5-5: $420.00',
      'Cost · claude-haiku-5-5: $1.51',
    ])
    expect(lines(done, 'limits')).toEqual([
      'Claude Opus 5.5: 4,000 requests/min, 800,000 output tokens/min',
    ])
    const usage = done.calls.find((call) => call.url.pathname.endsWith('/analytics/usage'))!
    expect(usage.headers['anthropic-beta']).toBe('analytics-usage-cost-2026-08-24')
    expect(usage.url.searchParams.get('starting_at')).toBe('2026-12-01T00:00:00.000Z')
    expect(usage.url.searchParams.getAll('group_by[]')).toEqual(['model'])
  })

  it('a key Claude refuses ends the check, saying so', async () => {
    const done = await check('claude', ORDINARY, { [`GET ${CLAUDE}/me`]: reply(401) })
    expect(done).toMatchObject({
      card: null,
      error: 'The service refused this key.',
      refused: true,
    })
  })

  it('a call the key may not make is noted, and the rest still shows', async () => {
    const done = await check('claude', ADMIN, {
      ...me,
      [`GET ${CLAUDE}/users`]: { data: [], has_more: false },
      [`GET ${CLAUDE}/rate_limits`]: reply(403, { error: { type: 'permission_error' } }),
    })
    expect(lines(done, 'limits')).toEqual(['(Not allowed for this key.)'])
    expect(lines(done, 'account')).toContain('Members: 0')
  })
})

describe('OpenAI', () => {
  const KEY = 'sk-admin-openai-0000-wxyz'
  it('the organization, its owners, this month’s cost and tokens, and project limits', async () => {
    const page = (ids: string[], hasMore: boolean) => ({
      data: ids.map((id) => ({
        id,
        name: id === 'user-1' ? 'Olga Owner' : `Reader ${id}`,
        email: `${id}@acme.test`,
        role: id === 'user-1' ? 'owner' : 'reader',
      })),
      has_more: hasMore,
      last_id: ids.at(-1),
    })
    const done = await check('openai', KEY, {
      [`GET ${OPENAI}`]: { id: 'org-9', name: 'acme', title: 'Acme Inc', personal: false },
      [`GET ${OPENAI}/users`]: (call: Call) =>
        reply(
          200,
          call.url.searchParams.get('after')
            ? page(['user-3'], false)
            : page(['user-1', 'user-2'], true),
        ),
      [`GET ${OPENAI}/costs`]: {
        data: [
          { results: [{ amount: { value: 1.5, currency: 'usd' }, line_item: 'gpt-5, input' }] },
          { results: [{ amount: { value: 2.25, currency: 'usd' }, line_item: 'gpt-5, output' }] },
        ],
      },
      [`GET ${OPENAI}/usage/completions`]: {
        data: [
          {
            results: [
              { model: 'gpt-5', input_tokens: 1000, output_tokens: 200, num_model_requests: 3 },
            ],
          },
          {
            results: [
              { model: 'gpt-5', input_tokens: 500, output_tokens: 100, num_model_requests: 2 },
            ],
          },
        ],
      },
      [`GET ${OPENAI}/projects`]: {
        data: [
          { id: 'proj_a', name: 'Default project', status: 'active' },
          { id: 'proj_old', name: 'Old', status: 'archived' },
        ],
      },
      [`GET ${OPENAI}/projects/proj_a/rate_limits`]: {
        data: [{ model: 'gpt-5', max_requests_per_1_minute: 500, max_tokens_per_1_minute: 30000 }],
      },
    })
    expect(lines(done, 'account')).toEqual([
      'Organization: Acme Inc',
      'Organization ID: org-9',
      'Personal: No',
      'Members: 3',
      'Owner: Olga Owner <user-1@acme.test>',
    ])
    expect(JSON.stringify(done.card)).not.toContain('user-2@acme.test')
    expect(lines(done, 'usage')).toEqual([
      'Cost this month: $3.75',
      'Cost · gpt-5, output: $2.25',
      'Cost · gpt-5, input: $1.50',
      'gpt-5: 1,500 in, 300 out, 5 requests',
    ])
    expect(lines(done, 'limits')).toEqual([
      'Default project · gpt-5: 500 requests/min, 30,000 tokens/min',
    ])
    const costs = done.calls.find((call) => call.url.pathname.endsWith('/costs'))!
    expect(costs.url.searchParams.get('start_time')).toBe(String(Date.UTC(2026, 11, 1) / 1000))
    expect(done.calls.some((call) => call.url.pathname.includes('proj_old'))).toBe(false)
  })

  it('a key OpenAI refuses ends the check, saying so', async () => {
    const done = await check('openai', 'sk-proj-revoked-1234', { [`GET ${OPENAI}`]: reply(401) })
    expect(done).toMatchObject({
      card: null,
      error: 'The service refused this key.',
      refused: true,
    })
  })

  // A project or service-account key works, but the organization's endpoints answer it 403 (as a
  // live service-account key did on 2026-12-18): /v1/me still says whose it is.
  const ME = 'https://api.openai.com/v1/me'
  const NOT_ADMIN = 'Identity Edge route authentication policy does not accept this credential'
  const ADMIN_ONLY = '(Needs an Admin key (sk-admin-…).)'

  it('a service-account key: its name, its organization, its role and project', async () => {
    const done = await check('openai', 'sk-svcacct-project-key-0000-wxyz', {
      [`GET ${OPENAI}`]: reply(403, NOT_ADMIN),
      [`GET ${ME}`]: reply(
        200,
        {
          id: 'user-sa1',
          object: 'user',
          created: 1790597582,
          name: 'Billing bot',
          email: null,
          phone_number: '+15550100',
          orgs: {
            object: 'list',
            data: [
              {
                id: 'org-other',
                name: 'other',
                title: 'Other Org',
                role: 'owner',
                personal: true,
                is_default: true,
                description: 'Personal org for someone@other.test',
              },
              {
                id: 'org-9',
                name: 'acme',
                title: 'Acme Inc',
                role: 'reader',
                personal: false,
                is_default: false,
                description: 'Personal org for founder@acme.test',
              },
            ],
          },
        },
        { 'openai-organization': 'acme', 'openai-project': 'proj_a' },
      ),
    })
    expect(lines(done, 'account')).toEqual([
      'Service account: Billing bot',
      'Created: 2026-09-28',
      'Organization: Acme Inc',
      'Organization ID: org-9',
      'Personal: No',
      'Role: Reader',
      'Project ID: proj_a',
    ])
    expect(JSON.stringify(done.card)).not.toMatch(/someone@|founder@|5550100|Other Org/)
    expect(lines(done, 'usage')).toEqual([ADMIN_ONLY])
    expect(lines(done, 'limits')).toEqual([ADMIN_ONLY])
    expect(done.calls.map((call) => call.url.pathname)).toEqual(['/v1/organization', '/v1/me'])
  })

  it('a user’s project key: their name and email, and their one organization', async () => {
    const done = await check('openai', 'sk-proj-user-key-0000-wxyz', {
      [`GET ${OPENAI}`]: reply(403, { error: { message: 'Missing scopes: api.management.read' } }),
      [`GET ${ME}`]: {
        name: 'Olga Owner',
        email: 'olga@acme.test',
        created: 1700000000,
        orgs: { data: [{ id: 'org-9', name: 'acme', title: 'Acme Inc', role: 'owner' }] },
      },
    })
    expect(lines(done, 'account')).toEqual([
      'Name: Olga Owner',
      'Email: olga@acme.test',
      'Organization: Acme Inc',
      'Organization ID: org-9',
      'Role: Owner',
    ])
  })

  it('of several organizations and no header naming one, none is guessed', async () => {
    const done = await check('openai', 'sk-proj-user-key-0000-wxyz', {
      [`GET ${OPENAI}`]: reply(403),
      [`GET ${ME}`]: {
        name: 'Olga Owner',
        orgs: {
          data: [
            { id: 'org-1', title: 'One' },
            { id: 'org-2', title: 'Two' },
          ],
        },
      },
    })
    expect(lines(done, 'account')).toEqual(['Name: Olga Owner'])
  })

  it('when /v1/me doesn’t answer, the account is noted as not allowed', async () => {
    const done = await check('openai', 'sk-proj-user-key-0000-wxyz', {
      [`GET ${OPENAI}`]: reply(403),
    })
    expect(lines(done, 'account')).toEqual(['(Not allowed for this key.)'])
    expect(lines(done, 'usage')).toEqual([ADMIN_ONLY])
    expect(lines(done, 'limits')).toEqual([ADMIN_ONLY])
  })
})

describe('OpenRouter', () => {
  const routes = {
    'GET https://openrouter.ai/api/v1/key': {
      data: {
        label: 'sk-or-v1-abc...xyz',
        limit: 20,
        limit_remaining: 12.5,
        limit_reset: 'monthly',
        usage: 30.123,
        usage_monthly: 7.5,
        is_free_tier: false,
        is_management_key: false,
        expires_at: null,
        free_model_daily_requests: { used: 1234, limit: 2000, remaining: 766 },
      },
    },
  }
  it('the key’s spend and limit; the credits need a management key', async () => {
    const done = await check('openrouter', 'sk-or-v1-key-0000', {
      ...routes,
      'GET https://openrouter.ai/api/v1/credits': reply(403),
    })
    expect(lines(done, 'account')).toEqual([
      'Key: sk-or-v1-abc...xyz',
      'Free tier: No',
      'Management key: No',
    ])
    expect(lines(done, 'usage')).toEqual(['This key this month: $7.50', 'This key in all: $30.12'])
    expect(lines(done, 'limits')).toEqual([
      'This key’s spending limit: $12.50 left of $20.00',
      'Limit resets: monthly',
      'Free model requests today: 1,234 of 2,000 (766 left)',
    ])
    expect(lines(done, 'balance')).toEqual([
      '(Not allowed for this key: the account’s credits need a management key.)',
    ])
  })

  it('free model requests without a daily limit show the count alone', async () => {
    const key = routes['GET https://openrouter.ai/api/v1/key'] as { data: object }
    const done = await check('openrouter', 'sk-or-v1-key-0000', {
      'GET https://openrouter.ai/api/v1/key': {
        data: { ...key.data, free_model_daily_requests: { used: 12, limit: null } },
      },
    })
    expect(lines(done, 'limits')).toContain('Free model requests today: 12')
  })

  it('with a management key, the credits left', async () => {
    const done = await check('openrouter', 'sk-or-v1-mgmt-0000', {
      ...routes,
      'GET https://openrouter.ai/api/v1/credits': {
        data: { total_credits: 100, total_usage: 42.25 },
      },
    })
    expect(lines(done, 'balance')).toEqual([
      'Credits left: $57.75',
      'Credits bought: $100.00',
      'Credits used: $42.25',
    ])
  })
})

describe('ElevenLabs', () => {
  it('the user, the tier, characters used of the limit, and voice slots', async () => {
    const done = await check('elevenlabs', 'xi-key-0000-abcd', {
      'GET https://api.elevenlabs.io/v1/user': {
        user_id: 'u-1',
        email: 'eve@acme.test',
        first_name: 'Eve',
        xi_api_key_preview: 'sk_…abcd',
        seat_type: 'workspace_admin',
      },
      'GET https://api.elevenlabs.io/v1/user/subscription': {
        tier: 'creator',
        status: 'active',
        billing_period: 'monthly_period',
        character_count: 12000,
        character_limit: 100000,
        next_character_count_reset_unix: 1798761600,
        voice_slots_used: 3,
        voice_limit: 30,
      },
    })
    expect(lines(done, 'account')).toEqual([
      'Email: eve@acme.test',
      'Name: Eve',
      'User ID: u-1',
      'Seat: workspace_admin',
    ])
    expect(lines(done, 'usage')).toEqual([
      'Characters: 12,000 of 100,000 (88,000 left)',
      'Characters reset: 2027-01-01 00:00 UTC',
    ])
    expect(lines(done, 'limits')).toEqual([
      'Characters a month: 100,000',
      'Voice slots: 3 of 30 (27 left)',
    ])
    expect(JSON.stringify(done.card)).not.toContain('sk_…abcd')
    expect(done.calls[0]!.headers['xi-api-key']).toBe('xi-key-0000-abcd')
  })

  it('a key limited to the subscription still shows it', async () => {
    const done = await check('elevenlabs', 'xi-key-0000-abcd', {
      'GET https://api.elevenlabs.io/v1/user': reply(401),
      'GET https://api.elevenlabs.io/v1/user/subscription': {
        tier: 'free',
        character_count: 1,
        character_limit: 10,
      },
    })
    expect(lines(done, 'plan')).toEqual(['Tier: free'])
    expect(lines(done, 'account')).toEqual(['(The service refused this key.)'])
  })
})

describe('DeepSeek, Replicate and the Vercel AI Gateway', () => {
  it('DeepSeek: the balance in each currency', async () => {
    const done = await check('deepseek', 'sk-deepseek-0000', {
      'GET https://api.deepseek.com/user/balance': {
        is_available: true,
        balance_infos: [
          {
            currency: 'CNY',
            total_balance: '110.00',
            granted_balance: '10.00',
            topped_up_balance: '100.00',
          },
        ],
      },
    })
    expect(lines(done, 'balance')).toEqual([
      'Can make calls: Yes',
      'Balance (CNY): CN¥110.00',
      'Granted (CNY): CN¥10.00',
      'Topped up (CNY): CN¥100.00',
    ])
    expect(lines(done, 'account')).toEqual(['(Not available from this service.)'])
  })

  it('Replicate: the account’s name only', async () => {
    const done = await check('replicate', 'r8_token_0000', {
      'GET https://api.replicate.com/v1/account': {
        type: 'organization',
        username: 'acme',
        name: 'Acme',
        github_url: 'https://github.com/acme',
      },
    })
    expect(lines(done, 'account')).toEqual([
      'Username: acme',
      'Name: Acme',
      'Type: organization',
      'GitHub: https://github.com/acme',
    ])
  })

  it('the AI Gateway: credits left and the token pass', async () => {
    const done = await check('vercel-ai-gateway', 'vck_gateway_0000', {
      'GET https://ai-gateway.vercel.sh/v1/credits': {
        balance: '95.50',
        total_used: '4.50',
        token_pass: { granted: 10, remaining: 7.5, resets_at: '2027-01-01T00:00:00Z' },
      },
    })
    expect(lines(done, 'balance')).toEqual([
      'Credits left: $95.50',
      'Used in all: $4.50',
      'Token pass left: $7.50 of $10.00',
      'Token pass resets: 2027-01-01 00:00 UTC',
    ])
  })
})

describe('Vercel', () => {
  it('the user, teams and plans, limits, and this month’s charges by product', async () => {
    const charges = [
      { BilledCost: 12.5, BillingCurrency: 'USD', ServiceName: 'Functions' },
      { BilledCost: 2.5, BillingCurrency: 'USD', ServiceName: 'Functions' },
      { BilledCost: 20, BillingCurrency: 'USD', ServiceName: 'Pro plan' },
      { BilledCost: 0, BillingCurrency: 'USD', ServiceName: 'Edge Requests' },
    ]
    const done = await check('vercel', 'vercel-token-0000', {
      'GET https://api.vercel.com/v2/user': {
        user: {
          username: 'ann',
          name: 'Ann',
          email: 'ann@acme.test',
          defaultTeamId: 'team_1',
          resourceConfig: { concurrentBuilds: 12, nodeType: 'standard' },
        },
      },
      'GET https://api.vercel.com/v2/teams': {
        teams: [
          {
            id: 'team_1',
            name: 'Acme',
            slug: 'acme',
            billing: { plan: 'pro' },
            membership: { role: 'OWNER' },
          },
        ],
      },
      'GET https://api.vercel.com/v1/billing/charges': reply(
        200,
        charges.map((line) => JSON.stringify(line)).join('\n'),
        { 'content-type': 'application/jsonl' },
      ),
    })
    expect(lines(done, 'account')).toEqual(['Username: ann', 'Name: Ann', 'Email: ann@acme.test'])
    expect(lines(done, 'plan')).toEqual(['Acme: pro, your role owner'])
    expect(lines(done, 'limits')).toEqual(['Concurrent builds: 12'])
    expect(lines(done, 'usage')).toEqual([
      'Team: Acme',
      'Charges this month: $35.00',
      'Pro plan: $20.00',
      'Functions: $15.00',
    ])
    const asked = done.calls.find((call) => call.url.pathname === '/v1/billing/charges')!
    expect(Object.fromEntries(asked.url.searchParams)).toEqual({
      teamId: 'team_1',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-18T10:20:00.000Z',
    })
  })
})

describe('Cloudflare', () => {
  const CF = 'https://api.cloudflare.com/client/v4'
  const billing = {
    result: {
      balance: 12.34,
      next_bill_date: '2027-01-01T00:00:00Z',
      account_type: 'self_serve',
      card_number: '4242',
      card_expiry_month: 4,
      card_expiry_year: 2030,
      primary_email: 'billing@acme.test',
    },
  }
  it('a user token: the user, its accounts, the plan and the balance, never the card', async () => {
    const done = await check('cloudflare', 'cf-user-token-0000', {
      [`GET ${CF}/user/tokens/verify`]: reply(
        200,
        { result: { id: 't1', status: 'active', expires_on: null } },
        { ratelimit: '"default";r=1199;t=300', 'ratelimit-policy': '"default";q=1200;w=300' },
      ),
      [`GET ${CF}/user`]: {
        result: {
          email: 'ann@acme.test',
          first_name: 'Ann',
          last_name: 'Lee',
          two_factor_authentication_enabled: true,
        },
      },
      [`GET ${CF}/accounts`]: { result: [{ id: 'a'.repeat(32), name: 'Acme', type: 'standard' }] },
      [`GET ${CF}/accounts/${'a'.repeat(32)}/subscriptions`]: {
        result: [
          {
            rate_plan: { public_name: 'Workers Paid' },
            price: 5,
            currency: 'USD',
            frequency: 'monthly',
            state: 'Paid',
          },
        ],
      },
      [`GET ${CF}/accounts/${'a'.repeat(32)}/billing/profile`]: billing,
    })
    expect(lines(done, 'account')).toEqual([
      'Token: active',
      'Token expires: Never',
      'Email: ann@acme.test',
      'Name: Ann Lee',
      'Two-factor sign-in: Yes',
      'Account: Acme (standard)',
    ])
    expect(lines(done, 'limits')).toEqual(['API calls: 1,199 of 1,200 left per 5 minutes'])
    expect(lines(done, 'plan')).toEqual(['Workers Paid: $5.00, monthly, Paid'])
    expect(lines(done, 'balance')).toEqual([
      'Balance: $12.34',
      'Next bill: 2027-01-01',
      'Account type: self_serve',
    ])
    expect(JSON.stringify(done.card)).not.toMatch(/4242|2030|billing@acme/)
  })

  it('an account token needs its account ID, and verifies under it', async () => {
    const missing = await check('cloudflare', 'cfat_account_token_0000', {})
    expect(missing.error).toBe(
      'An account token (cfat_…) needs its account ID: add it and check again.',
    )
    expect(missing.calls).toEqual([])

    const id = 'b'.repeat(32)
    const done = await check(
      'cloudflare',
      'cfat_account_token_0000',
      {
        [`GET ${CF}/accounts/${id}/tokens/verify`]: { result: { status: 'active' } },
        [`GET ${CF}/accounts`]: { result: [] },
        [`GET ${CF}/accounts/${id}/billing/profile`]: billing,
      },
      { values: { accountId: id } },
    )
    expect(lines(done, 'balance')[0]).toBe('Balance: $12.34')
    expect(done.calls.some((call) => call.url.pathname === '/client/v4/user')).toBe(false)
  })
})

describe('DigitalOcean, Netlify and GitHub', () => {
  it('DigitalOcean: the account, its limits, and this month’s usage and balance', async () => {
    const done = await check('digitalocean', 'dop_v1_token_0000', {
      'GET https://api.digitalocean.com/v2/account': {
        account: {
          email: 'ann@acme.test',
          email_verified: true,
          status: 'active',
          team: { name: 'Acme' },
          droplet_limit: 25,
          floating_ip_limit: 3,
        },
      },
      'GET https://api.digitalocean.com/v2/customers/my/balance': {
        month_to_date_balance: '23.44',
        account_balance: '12.23',
        month_to_date_usage: '11.21',
        generated_at: '2026-12-18T09:00:00Z',
      },
    })
    expect(lines(done, 'account')).toEqual([
      'Email: ann@acme.test',
      'Email verified: Yes',
      'Team: Acme',
      'Status: active',
    ])
    expect(lines(done, 'limits')).toEqual(['Droplets: 25', 'Reserved IPs: 3'])
    expect(lines(done, 'usage')).toEqual(['Usage this month: $11.21'])
    expect(lines(done, 'balance')).toEqual([
      'Month to date: $23.44',
      'Account balance: $12.23',
      'As of: 2026-12-18 09:00 UTC',
    ])
  })

  it('Netlify: the user, each team’s type, sites and members used of those included', async () => {
    const done = await check('netlify', 'nfp_token_0000', {
      'GET https://api.netlify.com/api/v1/user': {
        full_name: 'Ann Lee',
        email: 'ann@acme.test',
        site_count: 4,
      },
      'GET https://api.netlify.com/api/v1/accounts': [
        {
          name: 'Acme',
          type_name: 'Pro',
          billing_period: 'monthly',
          capabilities: {
            sites: { included: 500, used: 4 },
            collaborators: { included: 3, used: 2 },
          },
        },
      ],
    })
    expect(lines(done, 'plan')).toEqual(['Acme: Pro, billed monthly'])
    expect(lines(done, 'limits')).toEqual([
      'Acme · sites: 4 of 500 (496 left)',
      'Acme · members: 2 of 3 (1 left)',
    ])
    expect(lines(done, 'usage')).toEqual(['(Not available from this service.)'])
  })

  it('GitHub: the user, the primary email only, the plan, rate limits and billed usage', async () => {
    const done = await check('github', 'github_pat_token_0000', {
      'GET https://api.github.com/user': {
        login: 'ann',
        name: 'Ann',
        email: null,
        plan: { name: 'pro', private_repos: 9999, collaborators: 0 },
      },
      'GET https://api.github.com/user/emails': [
        { email: 'other@acme.test', primary: false, verified: true },
        { email: 'ann@acme.test', primary: true, verified: true },
      ],
      'GET https://api.github.com/rate_limit': {
        resources: {
          core: { limit: 5000, remaining: 4990, reset: 1797670800, used: 10 },
          search: { limit: 30, remaining: 30, reset: 1797670800, used: 0 },
        },
      },
      'GET https://api.github.com/users/ann/settings/billing/usage': {
        usageItems: [
          { product: 'actions', netAmount: 1.5 },
          { product: 'actions', netAmount: 0.5 },
          { product: 'copilot', netAmount: 10 },
        ],
      },
    })
    expect(lines(done, 'account')).toEqual(['Login: ann', 'Name: Ann', 'Email: ann@acme.test'])
    expect(JSON.stringify(done.card)).not.toContain('other@acme.test')
    expect(lines(done, 'plan')).toEqual([
      'Plan: pro',
      'Private repositories: 9,999',
      'Collaborators: 0',
    ])
    expect(lines(done, 'limits')).toEqual([
      'API calls · core: 4,990 of 5,000 left, resets 2026-12-19 09:00 UTC',
      'API calls · search: 30 of 30 left, resets 2026-12-19 09:00 UTC',
    ])
    expect(lines(done, 'usage')).toEqual([
      'Billed this month: $12.00',
      'copilot: $10.00',
      'actions: $2.00',
    ])
    const usage = done.calls.find((call) => call.url.pathname.includes('/billing/usage'))!
    expect(Object.fromEntries(usage.url.searchParams)).toEqual({ year: '2026', month: '12' })
  })
})

describe('Twilio', () => {
  const SID = 'AC' + 'a'.repeat(32)
  const TOKEN = 'twilio-auth-token-0000'
  const BASE = `https://api.twilio.com/2010-04-01/Accounts/${SID}`
  it('the account, this month’s spend and the balance, and never its Auth Token', async () => {
    const done = await check(
      'twilio',
      TOKEN,
      {
        [`GET ${BASE}.json`]: {
          sid: SID,
          friendly_name: 'ann@acme.test',
          status: 'active',
          type: 'Full',
          auth_token: 'the-accounts-own-auth-token',
          date_created: 'Thu, 30 Jul 2015 20:00:00 +0000',
        },
        [`GET ${BASE}/Balance.json`]: { account_sid: SID, balance: '25.50', currency: 'USD' },
        [`GET ${BASE}/Usage/Records/ThisMonth.json`]: {
          usage_records: [
            { category: 'totalprice', price: '7.25', price_unit: 'usd' },
            {
              category: 'sms',
              description: 'SMS',
              count: '120',
              count_unit: 'messages',
              price: '6.00',
              price_unit: 'usd',
            },
            {
              category: 'sms-outbound',
              description: 'Outbound SMS',
              count: '120',
              count_unit: 'messages',
              price: '6.00',
              price_unit: 'usd',
            },
            {
              category: 'calls',
              description: 'Voice Minutes',
              count: '0',
              count_unit: 'calls',
              price: '0',
              price_unit: 'usd',
            },
          ],
        },
      },
      { values: { accountSid: SID } },
    )
    expect(lines(done, 'account')).toEqual([
      'Name: ann@acme.test',
      'Status: active',
      'Type: Full',
      'Opened: 2015-07-30 20:00 UTC',
    ])
    expect(lines(done, 'usage')).toEqual(['Spent this month: $7.25', 'SMS: 120 messages, $6.00'])
    expect(lines(done, 'balance')).toEqual(['Balance: $25.50'])
    expect(JSON.stringify(done.card)).not.toContain('the-accounts-own-auth-token')
    expect(done.calls[0]!.headers.authorization).toBe(
      `Basic ${Buffer.from(`${SID}:${TOKEN}`).toString('base64')}`,
    )
  })

  it('a wrong SID or token is refused in Twilio’s words', async () => {
    const done = await check(
      'twilio',
      TOKEN,
      { [`GET ${BASE}.json`]: reply(401), [`GET ${BASE}/Balance.json`]: reply(401) },
      { values: { accountSid: SID } },
    )
    expect(done.error).toBe('Twilio refused this Account SID and Auth Token.')
  })
})

describe('SendGrid', () => {
  const API = 'https://api.sendgrid.com/v3'
  it('asks only what the key’s scopes allow, and notes the rest', async () => {
    const done = await check('sendgrid', 'SG.key-0000', {
      [`GET ${API}/scopes`]: reply(
        200,
        { scopes: ['user.email.read', 'user.credits.read', 'mail.send'] },
        { 'x-ratelimit-limit': '600', 'x-ratelimit-remaining': '599' },
      ),
      [`GET ${API}/user/email`]: { email: 'ann@acme.test' },
      [`GET ${API}/user/credits`]: {
        remain: 200,
        total: 1000,
        used: 800,
        overage: 0,
        next_reset: '2027-01-01',
        reset_frequency: 'monthly',
      },
    })
    // The profile needs a scope this key hasn't: the account section says so beside the rest.
    expect(lines(done, 'account')).toEqual([
      'Key permissions: 3',
      'Email: ann@acme.test',
      '(Not allowed for this key.)',
    ])
    expect(lines(done, 'balance')).toEqual([
      'Emails left: 200 of 1,000',
      'Emails used: 800',
      'Overage: 0',
      'Resets: 2027-01-01',
      'Reset every: monthly',
    ])
    expect(lines(done, 'plan')).toEqual(['(Not allowed for this key.)'])
    expect(lines(done, 'usage')).toEqual(['(Not allowed for this key.)'])
    expect(lines(done, 'limits')).toEqual(['API calls: 599 of 600 left this window'])
    const asked = done.calls.map((call) => call.url.pathname)
    expect(asked).not.toContain('/v3/user/account')
    expect(asked).not.toContain('/v3/stats')
  })

  it('this month’s sending, summed', async () => {
    const done = await check('sendgrid', 'SG.key-0000', {
      [`GET ${API}/scopes`]: { scopes: ['stats.read'] },
      [`GET ${API}/stats`]: [
        {
          date: '2026-12-01',
          stats: [{ metrics: { requests: 100, delivered: 97, bounces: 2, spam_reports: 1 } }],
        },
      ],
    })
    expect(lines(done, 'usage')).toEqual([
      'Requests: 100',
      'Delivered: 97',
      'Bounces: 2',
      'Spam reports: 1',
    ])
    const stats = done.calls.find((call) => call.url.pathname === '/v3/stats')!
    expect(stats.url.searchParams.get('start_date')).toBe('2026-12-01')
  })
})

describe('Resend, Mailgun and Brevo', () => {
  it('Resend: emails today and this month against their caps', async () => {
    const done = await check('resend', 're_key_0000', {
      'GET https://api.resend.com/usage': {
        emails: {
          daily: { used: 12, limit: 100, resets_at: '2026-12-19T00:00:00Z' },
          monthly: { used: 1200, limit: null },
        },
        domains: { used: 1, limit: 1 },
        rate_limit: { limit: 2, duration: 'second' },
      },
    })
    expect(lines(done, 'usage')).toEqual([
      'Emails today: 12 of 100',
      'Emails today: resets: 2026-12-19 00:00 UTC',
      'Emails this month: 1,200 (no cap)',
    ])
    expect(lines(done, 'limits')).toEqual(['Domains: 1 of 1', 'API calls: 2 per second'])
    expect(done.calls[0]!.headers['user-agent']).toBe('API-Accounts/test')
  })

  it('Resend: a sending key is told what it needs', async () => {
    const done = await check('resend', 're_key_0000', {
      'GET https://api.resend.com/usage': reply(403),
    })
    expect(lines(done, 'usage')).toEqual([
      '(Not allowed for this key: usage needs a full-access key.)',
    ])
  })

  it('Mailgun: asks the region chosen, and names the region when both calls are refused', async () => {
    const done = await check(
      'mailgun',
      'mailgun-key-0000',
      {
        'GET https://api.eu.mailgun.net/v5/users/me': {
          name: 'Ann',
          email: 'ann@acme.test',
          role: 'admin',
          tfa_enabled: true,
        },
        'GET https://api.eu.mailgun.net/v5/accounts/limit/custom/monthly': {
          limit: 50000,
          current: 1234,
        },
      },
      { values: { region: 'eu' } },
    )
    expect(lines(done, 'account')).toEqual([
      'Name: Ann',
      'Email: ann@acme.test',
      'Role: admin',
      'Two-factor sign-in: Yes',
    ])
    expect(lines(done, 'limits')).toEqual(['Emails this month: 1,234 of 50,000 (48,766 left)'])
    expect(done.calls[0]!.headers.authorization).toBe(
      `Basic ${Buffer.from('api:mailgun-key-0000').toString('base64')}`,
    )

    const wrongRegion = await check(
      'mailgun',
      'mailgun-key-0000',
      {
        'GET https://api.mailgun.net/v5/users/me': reply(401),
        'GET https://api.mailgun.net/v5/accounts/limit/custom/monthly': reply(401),
      },
      { values: { region: 'us' } },
    )
    expect(wrongRegion.error).toBe(
      'Mailgun refused this key: check that the region is the account’s.',
    )
  })

  it('Brevo: the account, plans and credits, never the SMTP login or the automation key', async () => {
    const done = await check('brevo', 'xkeysib-key-0000', {
      'GET https://api.brevo.com/v3/account': {
        email: 'ann@acme.test',
        firstName: 'Ann',
        lastName: 'Lee',
        companyName: 'Acme',
        plan: [{ type: 'free', creditsType: 'sendLimit', credits: 300, endDate: '2027-01-01' }],
        relay: {
          enabled: true,
          data: { userName: 'smtp-login@acme.test', relay: 'smtp-relay.brevo.com', port: 587 },
        },
        marketingAutomation: { key: 'ma-secret-key', enabled: true },
      },
    })
    expect(lines(done, 'account')).toEqual([
      'Email: ann@acme.test',
      'Name: Ann Lee',
      'Company: Acme',
    ])
    expect(lines(done, 'plan')).toEqual(['Plan: free, until 2027-01-01'])
    expect(lines(done, 'balance')).toEqual(['Credits (free): 300 sendLimit'])
    expect(JSON.stringify(done.card)).not.toMatch(/smtp-login|ma-secret-key/)
    expect(done.calls[0]!.headers['api-key']).toBe('xkeysib-key-0000')
  })

  it('Brevo: a refusal says the IP list may be why', async () => {
    const done = await check('brevo', 'xkeysib-key-0000', {
      'GET https://api.brevo.com/v3/account': reply(401),
    })
    expect(done.error).toContain('IP address')
  })
})

describe('every service', () => {
  it('has a module that checks, and offers what its card shows', async () => {
    expect(SERVICES).toHaveLength(17)
    for (const service of SERVICES) {
      expect(typeof (await service.load()).check, service.id).toBe('function')
      expect(service.offers.length, service.id).toBeGreaterThan(0)
    }
  })

  it('never puts the key in an address, and reads at most a megabyte of any answer', async () => {
    const KEY = 'sk-ant-admin01-never-in-a-url'
    const done = await check('claude', KEY, {
      [`GET ${CLAUDE}/me`]: { name: 'Acme' },
    })
    for (const call of done.calls) {
      expect(call.url.href).not.toContain(KEY)
      expect(call.maxBytes).toBe(ANSWER_MAX_BYTES)
    }
  })
})

describe('answers that go wrong', () => {
  const ME = `GET ${CLAUDE}/me`
  const KEY = 'sk-ant-api03-wrong-answers'
  it('one that never comes is given up on, in words', async () => {
    const done = await check(
      'claude',
      KEY,
      { [ME]: never },
      { timeouts: { callMs: 50, checkMs: 1000 } },
    )
    expect(lines(done, 'account')).toEqual(['(it didn’t answer in time)'])
  })

  it('a whole check that runs too long stops every call', async () => {
    const done = await check(
      'claude',
      KEY,
      { [ME]: never },
      { timeouts: { callMs: 1000, checkMs: 50 } },
    )
    expect(lines(done, 'account')).toEqual(['(it didn’t answer in time)'])
  })

  it('one too large, one not JSON, and a slow-down each say so', async () => {
    const large = await check('claude', KEY, { [ME]: tooLarge() })
    expect(lines(large, 'account')[0]).toMatch(
      /^\(The answer couldn’t be read: The answer is larger/,
    )
    const html = await check('claude', KEY, { [ME]: reply(200, '<html>maintenance</html>') })
    expect(lines(html, 'account')).toEqual(['(The service’s answer wasn’t JSON.)'])
    const busy = await check('claude', KEY, { [ME]: reply(429) })
    expect(lines(busy, 'account')).toEqual([
      '(The service asked to slow down: try again in a minute.)',
    ])
    const down = await check('claude', KEY, { [ME]: reply(503) })
    expect(lines(down, 'account')).toEqual(['(The service answered 503.)'])
  })

  it('what the guarded fetch refuses (a private address) is said, the check goes on', async () => {
    const done = await check('claude', KEY, {
      [ME]: () => {
        throw new Error('api.anthropic.com leads to a private address')
      },
    })
    expect(lines(done, 'account')).toEqual(['(api.anthropic.com leads to a private address)'])
  })

  it('a fault in a service’s own code is logged by name, without its message', async () => {
    const logger = createMemoryLogger()
    const done = await runCheck(
      {
        id: 'broken',
        label: 'Broken',
        offers: ['account'],
        fields: [],
        run: async ({ key }) => {
          throw new TypeError(`cannot read ${key}`)
        },
      },
      { key: KEY, values: {}, fetch: fakeApi({}).fetch, logger, userAgent: 'test' },
    )
    expect(done).toEqual({
      card: null,
      error: 'The check failed: see the server’s log.',
      refused: false,
    })
    expect(logger.entries).toEqual([
      {
        level: 'error',
        message: 'API Accounts: a check failed',
        context: { service: 'broken', error: 'TypeError' },
      },
    ])
    expect(JSON.stringify(logger.entries)).not.toContain(KEY)
  })
})
