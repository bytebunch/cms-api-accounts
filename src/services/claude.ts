import { NOTES, type Entry } from '../card'
import { cents, count, monthStart, num, str } from '../format'
import { at, list } from '../http'
import { query, take, type CheckInput } from './kit'

const API = 'https://api.anthropic.com/v1/organizations'
const VERSION = '2026-10-21'
const ANALYTICS_BETA = 'analytics-usage-cost-2026-08-24'
/** Members read in one page; the API allows up to 1,000. */
const MEMBERS_PAGE = 1000

/** An Admin key's prefix: only those read members, usage, cost and limits. */
export const isAdminKey = (key: string) => key.startsWith('sk-ant-admin')

export async function check({ key, now, ask, card }: CheckInput): Promise<void> {
  const headers = { 'x-api-key': key, 'anthropic-version': VERSION }
  const me = await ask(`${API}/me`, { headers })
  take(
    card,
    'account',
    me,
    (json) => {
      card.add('account', 'Organization', str(at(json, 'name')))
      card.add('account', 'Organization ID', str(at(json, 'id')))
    },
    { refusesKey: true },
  )

  if (!isAdminKey(key)) {
    const needsAdmin = 'Needs an Admin API key (sk-ant-admin…).'
    card.note('usage', needsAdmin)
    card.note('limits', needsAdmin)
    return
  }

  const analytics = { ...headers, 'anthropic-beta': ANALYTICS_BETA }
  const range = query({
    starting_at: monthStart(now).toISOString(),
    'group_by[]': 'model',
    limit: '100',
  })
  const [users, usage, cost, limits] = await Promise.all([
    ask(`${API}/users?limit=${MEMBERS_PAGE}`, { headers }),
    ask(`${API}/analytics/usage?${range}`, { headers: analytics }),
    ask(`${API}/analytics/cost?${range}`, { headers: analytics }),
    ask(`${API}/rate_limits`, { headers }),
  ])

  take(card, 'account', users, (json) => {
    const members = list(json, 'data')
    const more = at(json, 'has_more') === true
    card.add(
      'account',
      'Members',
      more ? `More than ${count(members.length)}` : count(members.length),
    )
    const admins = members.filter((member) => at(member, 'role') === 'admin')
    card.addList(
      'account',
      admins.map((member): Entry => ['Admin', person(member)]),
    )
  })

  take(card, 'usage', usage, (json) => {
    const rows = list(json, 'data')
    if (rows.length === 0) {
      card.note('usage', 'No usage recorded yet this month (it can take up to a day to appear).')
      return
    }
    const byModel = rows.map((row) => {
      const tokens = (name: string) => num(at(row, 'usage', name)) ?? 0
      const input = tokens('uncached_input_tokens') + tokens('cache_read_input_tokens')
      const entry: Entry = [
        modelName(row),
        `${count(input)} in, ${count(tokens('output_tokens'))} out, ${count(tokens('requests'))} requests`,
      ]
      return entry
    })
    card.addList('usage', byModel)
    const refreshed = str(at(json, 'data_refreshed_at'))
    if (refreshed)
      card.add('usage', 'Data complete up to', refreshed.slice(0, 16).replace('T', ' '))
  })

  take(card, 'usage', cost, (json) => {
    const totals = new Map<string, number>()
    for (const row of list(json, 'data')) {
      const amount = num(at(row, 'cost', 'amount'))
      if (amount !== null) totals.set(modelName(row), (totals.get(modelName(row)) ?? 0) + amount)
    }
    const all = [...totals.values()].reduce((sum, value) => sum + value, 0)
    card.add('usage', 'Cost this month', cents(all))
    card.addList(
      'usage',
      [...totals]
        .sort((a, b) => b[1] - a[1])
        .map(([model, amount]): Entry => [`Cost · ${model}`, cents(amount)]),
    )
  })

  take(card, 'limits', limits, (json) => {
    const groups = list(json, 'data')
    if (groups.length === 0) card.note('limits', NOTES.nothing)
    card.addList(
      'limits',
      groups.map((group): Entry => [
        str(at(group, 'group', 'display_name')) ?? str(at(group, 'group', 'type')) ?? 'Limit',
        list(group, 'limits')
          .map((limit) => `${count(at(limit, 'value'))} ${limitName(at(limit, 'type'))}`)
          .join(', '),
      ]),
    )
  })
}

function person(member: unknown): string {
  const name = str(at(member, 'name'))
  const email = str(at(member, 'email'))
  return name && email ? `${name} <${email}>` : (email ?? name ?? 'Unknown')
}

function modelName(row: unknown): string {
  return str(at(row, 'group', 'model')) ?? 'Other'
}

const LIMIT_NAMES: Record<string, string> = {
  requests_per_minute: 'requests/min',
  input_tokens_per_minute: 'input tokens/min',
  output_tokens_per_minute: 'output tokens/min',
  enqueued_batch_requests: 'queued batch requests',
}

function limitName(type: unknown): string {
  const name = str(type) ?? ''
  return LIMIT_NAMES[name] ?? name.replaceAll('_', ' ')
}
