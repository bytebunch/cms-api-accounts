import type { CardBuilder, Entry } from '../card'
import { count, day, money, monthStart, num, str, yesNo } from '../format'
import { at, list, type Answer, type Ask } from '../http'
import { bearer, query, take, type CheckInput } from './kit'

const API = 'https://api.openai.com/v1/organization'
/** Whose a key is: not in OpenAI's reference, but it answers every key the API accepts. */
const ME = 'https://api.openai.com/v1/me'
/** Members are read 100 at a time, up to this many pages. */
const MEMBER_PAGES = 5
/** Projects whose rate limits are shown. */
const LIMIT_PROJECTS = 2
const ADMIN_ONLY = 'Needs an Admin key (sk-admin-…).'

export async function check({ key, now, ask, card }: CheckInput): Promise<void> {
  const headers = bearer(key)
  const org = await ask(API, { headers })
  // Only an Admin key reads the organization; every other key OpenAI accepts is answered 403 by
  // each of its endpoints, so the rest of them aren't asked.
  if (!org.ok && org.reason === 'forbidden') {
    showOwner(card, key, org, await ask(ME, { headers }))
    card.note('usage', ADMIN_ONLY)
    card.note('limits', ADMIN_ONLY)
    return
  }
  take(
    card,
    'account',
    org,
    (json) => {
      card.add('account', 'Organization', str(at(json, 'title')) ?? str(at(json, 'name')))
      card.add('account', 'Organization ID', str(at(json, 'id')))
      card.add('account', 'Personal', yesNo(at(json, 'personal')))
    },
    { refusesKey: true },
  )

  const start = String(Math.floor(monthStart(now).getTime() / 1000))
  const [members, costs, usage, projects] = await Promise.all([
    readMembers(ask, headers),
    ask(`${API}/costs?${query({ start_time: start, limit: '31', 'group_by[]': 'line_item' })}`, {
      headers,
    }),
    ask(
      `${API}/usage/completions?${query({ start_time: start, bucket_width: '1d', limit: '31', 'group_by[]': 'model' })}`,
      { headers },
    ),
    ask(`${API}/projects?limit=20`, { headers }),
  ])

  if (members.ok) {
    const { found, more } = members
    card.add('account', 'Members', more ? `More than ${count(found.length)}` : count(found.length))
    card.addList(
      'account',
      found
        .filter((member) => at(member, 'role') === 'owner')
        .map((member): Entry => ['Owner', person(member)]),
    )
  } else card.note('account', members.detail)

  take(card, 'usage', costs, (json) => {
    const byItem = new Map<string, number>()
    let currency = 'USD'
    for (const result of list(json, 'data').flatMap((bucket) => list(bucket, 'results'))) {
      const value = num(at(result, 'amount', 'value'))
      if (value === null) continue
      currency = str(at(result, 'amount', 'currency')) ?? currency
      const item = str(at(result, 'line_item')) ?? 'Other'
      byItem.set(item, (byItem.get(item) ?? 0) + value)
    }
    const total = [...byItem.values()].reduce((sum, value) => sum + value, 0)
    card.add('usage', 'Cost this month', money(total, currency))
    card.addList(
      'usage',
      [...byItem]
        .sort((a, b) => b[1] - a[1])
        .map(([item, value]): Entry => [`Cost · ${item}`, money(value, currency)]),
    )
  })

  take(card, 'usage', usage, (json) => {
    const byModel = new Map<string, { input: number; output: number; requests: number }>()
    for (const result of list(json, 'data').flatMap((bucket) => list(bucket, 'results'))) {
      const model = str(at(result, 'model')) ?? 'Other'
      const sum = byModel.get(model) ?? { input: 0, output: 0, requests: 0 }
      sum.input += num(at(result, 'input_tokens')) ?? 0
      sum.output += num(at(result, 'output_tokens')) ?? 0
      sum.requests += num(at(result, 'num_model_requests')) ?? 0
      byModel.set(model, sum)
    }
    card.addList(
      'usage',
      [...byModel]
        .sort((a, b) => b[1].input + b[1].output - (a[1].input + a[1].output))
        .map(([model, sum]): Entry => [
          model,
          `${count(sum.input)} in, ${count(sum.output)} out, ${count(sum.requests)} requests`,
        ]),
    )
  })

  const active = projects.ok
    ? list(projects.json, 'data')
        .filter((project) => at(project, 'status') !== 'archived')
        .slice(0, LIMIT_PROJECTS)
    : []
  if (!projects.ok) card.note('limits', projects.detail)
  const limits = await Promise.all(
    active.map((project) =>
      ask(
        `${API}/projects/${encodeURIComponent(str(at(project, 'id')) ?? '')}/rate_limits?limit=100`,
        {
          headers,
        },
      ),
    ),
  )
  limits.forEach((answer, index) => {
    const project = str(at(active[index], 'name')) ?? 'Project'
    take(card, 'limits', answer, (json) => {
      card.addList(
        'limits',
        list(json, 'data').map((limit): Entry => [
          `${project} · ${str(at(limit, 'model')) ?? 'model'}`,
          `${count(at(limit, 'max_requests_per_1_minute'))} requests/min, ${count(at(limit, 'max_tokens_per_1_minute'))} tokens/min`,
        ]),
      )
    })
  })
}

type Members = { ok: true; found: unknown[]; more: boolean } | { ok: false; detail: string }

/** Reads the members a page at a time, `MEMBER_PAGES` pages at most. */
async function readMembers(ask: Ask, headers: Record<string, string>): Promise<Members> {
  const found: unknown[] = []
  let after: string | null = null
  for (let page = 0; page < MEMBER_PAGES; page++) {
    const answer = await ask(`${API}/users?${query({ limit: '100', after: after ?? undefined })}`, {
      headers,
    })
    if (!answer.ok) return found.length > 0 ? { ok: true, found, more: true } : answer
    const members = list(answer.json, 'data')
    found.push(...members)
    after = str(at(answer.json, 'last_id')) ?? str(at(members.at(-1), 'id'))
    if (at(answer.json, 'has_more') !== true || !after) return { ok: true, found, more: false }
  }
  return { ok: true, found, more: true }
}

/**
 * Whose a key is that can't read the organization: a person's name and email, or a service
 * account's name. Of their organizations, only the one the key belongs to, which OpenAI names in a
 * header of every answer (or the only one there is): its role there, and the key's project. Never
 * an organization's description, which names a person, nor a phone number.
 */
function showOwner(
  card: CardBuilder,
  key: string,
  forbidden: Answer & { ok: false },
  me: Answer,
): void {
  if (!me.ok) {
    card.note('account', forbidden.detail)
    return
  }
  const { json, headers } = me
  if (key.startsWith('sk-svcacct-')) {
    card.add('account', 'Service account', str(at(json, 'name')))
    card.add('account', 'Created', day(at(json, 'created')))
  } else {
    card.add('account', 'Name', str(at(json, 'name')))
    card.add('account', 'Email', str(at(json, 'email')))
  }
  const orgs = list(json, 'orgs', 'data')
  const named = headers.get('openai-organization')
  const ours =
    orgs.find((org) => named !== null && at(org, 'name') === named) ??
    (orgs.length === 1 ? orgs[0] : undefined)
  if (ours !== undefined) {
    card.add('account', 'Organization', str(at(ours, 'title')) ?? str(at(ours, 'name')))
    card.add('account', 'Organization ID', str(at(ours, 'id')))
    card.add('account', 'Personal', yesNo(at(ours, 'personal')))
    card.add('account', 'Role', role(at(ours, 'role')))
  }
  card.add('account', 'Project ID', str(headers.get('openai-project')))
}

/** `reader` as `Reader`, `billing_admin` as `Billing admin`. */
function role(value: unknown): string | null {
  const name = str(value)
  return name ? `${name.charAt(0).toUpperCase()}${name.slice(1).replaceAll('_', ' ')}` : null
}

function person(member: unknown): string {
  const name = str(at(member, 'name'))
  const email = str(at(member, 'email'))
  return name && email ? `${name} <${email}>` : (email ?? name ?? 'Unknown')
}
