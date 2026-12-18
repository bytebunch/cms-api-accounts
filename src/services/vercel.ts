import type { Entry } from '../card'
import { count, money, monthStart, num, str, yesNo } from '../format'
import { at, list } from '../http'
import { bearer, query, take, type CheckInput } from './kit'

const API = 'https://api.vercel.com'

export async function check({ key, now, ask, card }: CheckInput): Promise<void> {
  const headers = bearer(key)
  const [user, teams] = await Promise.all([
    ask(`${API}/v2/user`, { headers }),
    ask(`${API}/v2/teams?limit=20`, { headers }),
  ])

  const defaultTeam = user.ok ? str(at(user.json, 'user', 'defaultTeamId')) : null
  take(
    card,
    ['account', 'limits'],
    user,
    (json) => {
      const it = at(json, 'user')
      card.add('account', 'Username', str(at(it, 'username')))
      card.add('account', 'Name', str(at(it, 'name')))
      card.add('account', 'Email', str(at(it, 'email')))
      card.add('account', 'Token limited', yesNo(at(json, 'limited')))
      const blocked = at(it, 'softBlock')
      if (blocked && typeof blocked === 'object') {
        card.add('account', 'Blocked', str(at(blocked, 'reason')) ?? 'Yes')
      }
      card.add('plan', 'Personal plan', str(at(it, 'billing', 'plan')))
      const config = at(it, 'resourceConfig')
      if (config && typeof config === 'object') {
        card.addList(
          'limits',
          Object.entries(config)
            .filter(([, value]) => num(value) !== null)
            .map(([name, value]): Entry => [words(name), count(value)]),
        )
      }
    },
    { refusesKey: true },
  )

  const teamList = teams.ok ? list(teams.json, 'teams') : []
  take(card, 'plan', teams, () => {
    card.addList(
      'plan',
      teamList.map((team): Entry => [
        str(at(team, 'name')) ?? str(at(team, 'slug')) ?? 'Team',
        [str(at(team, 'billing', 'plan')), str(at(team, 'membership', 'role'))?.toLowerCase()]
          .filter(Boolean)
          .join(', your role '),
      ]),
    )
  })

  const teamId = defaultTeam ?? str(at(teamList[0], 'id'))
  const charges = await ask(
    `${API}/v1/billing/charges?${query({
      teamId: teamId ?? undefined,
      from: monthStart(now).toISOString(),
      to: now.toISOString(),
    })}`,
    { headers, parse: 'jsonl' },
  )
  take(card, 'usage', charges, (json) => {
    const team = teamList.find((each) => at(each, 'id') === teamId)
    if (team) card.add('usage', 'Team', str(at(team, 'name')))
    const byService = new Map<string, number>()
    let currency = 'USD'
    for (const line of Array.isArray(json) ? json : []) {
      const cost = num(at(line, 'BilledCost'))
      if (cost === null) continue
      currency = str(at(line, 'BillingCurrency')) ?? currency
      const service = str(at(line, 'ServiceName')) ?? 'Other'
      byService.set(service, (byService.get(service) ?? 0) + cost)
    }
    const total = [...byService.values()].reduce((sum, value) => sum + value, 0)
    card.add('usage', 'Charges this month', money(total, currency))
    card.addList(
      'usage',
      [...byService]
        .filter(([, cost]) => cost !== 0)
        .sort((a, b) => b[1] - a[1])
        .map(([service, cost]): Entry => [service, money(cost, currency)]),
    )
  })
}

/** `concurrentBuilds` → `Concurrent builds`. */
function words(name: string): string {
  const spaced = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}
