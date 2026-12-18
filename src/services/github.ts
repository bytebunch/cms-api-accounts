import type { Entry } from '../card'
import { count, money, num, str, when } from '../format'
import { at, list } from '../http'
import { bearer, query, take, type CheckInput } from './kit'

const API = 'https://api.github.com'
const RATE_LIMITS = ['core', 'search', 'graphql'] as const

export async function check({ key, now, ask, card }: CheckInput): Promise<void> {
  const headers = {
    ...bearer(key),
    'x-github-api-version': '2022-11-28',
    accept: 'application/vnd.github+json',
  }
  const user = await ask(`${API}/user`, { headers })
  const login = user.ok ? str(at(user.json, 'login')) : null
  take(
    card,
    ['account', 'plan'],
    user,
    (json) => {
      card.add('account', 'Login', str(at(json, 'login')))
      card.add('account', 'Name', str(at(json, 'name')))
      card.add('plan', 'Plan', str(at(json, 'plan', 'name')))
      card.add('plan', 'Private repositories', count(at(json, 'plan', 'private_repos')))
      card.add('plan', 'Collaborators', count(at(json, 'plan', 'collaborators')))
    },
    { refusesKey: true },
  )

  const usageUrl = login
    ? `${API}/users/${encodeURIComponent(login)}/settings/billing/usage?${query({
        year: String(now.getUTCFullYear()),
        month: String(now.getUTCMonth() + 1),
      })}`
    : null
  const [emails, limits, usage] = await Promise.all([
    ask(`${API}/user/emails`, { headers }),
    ask(`${API}/rate_limit`, { headers }),
    usageUrl ? ask(usageUrl, { headers }) : null,
  ])

  // Only the primary address: the others are the owner's own business. A token that can't
  // read the addresses still shows the profile's public one.
  if (emails.ok) {
    const primary = list(emails.json).find((email) => at(email, 'primary') === true)
    card.add('account', 'Email', str(at(primary, 'email')))
  } else if (user.ok) card.add('account', 'Email', str(at(user.json, 'email')))

  take(card, 'limits', limits, (json) => {
    card.addList(
      'limits',
      RATE_LIMITS.map((name): Entry => {
        const it = at(json, 'resources', name)
        const limit = num(at(it, 'limit'))
        return [
          `API calls · ${name}`,
          limit === null
            ? null
            : `${count(at(it, 'remaining'))} of ${count(limit)} left, resets ${when(at(it, 'reset'))}`,
        ]
      }),
    )
  })

  if (usage) {
    take(card, 'usage', usage, (json) => {
      const byProduct = new Map<string, number>()
      for (const item of list(json, 'usageItems')) {
        const amount = num(at(item, 'netAmount'))
        if (amount === null) continue
        const product = str(at(item, 'product')) ?? 'Other'
        byProduct.set(product, (byProduct.get(product) ?? 0) + amount)
      }
      const total = [...byProduct.values()].reduce((sum, value) => sum + value, 0)
      card.add('usage', 'Billed this month', money(total))
      card.addList(
        'usage',
        [...byProduct]
          .sort((a, b) => b[1] - a[1])
          .map(([product, amount]): Entry => [product, money(amount)]),
      )
    })
  }
}
