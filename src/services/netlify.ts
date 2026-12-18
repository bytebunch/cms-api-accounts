import type { Entry } from '../card'
import { count, str, usedOf } from '../format'
import { at, list } from '../http'
import { bearer, take, type CheckInput } from './kit'

const API = 'https://api.netlify.com/api/v1'

export async function check({ key, ask, card }: CheckInput): Promise<void> {
  const headers = bearer(key)
  const [user, accounts] = await Promise.all([
    ask(`${API}/user`, { headers }),
    ask(`${API}/accounts`, { headers }),
  ])

  take(
    card,
    'account',
    user,
    (json) => {
      card.add('account', 'Name', str(at(json, 'full_name')))
      card.add('account', 'Email', str(at(json, 'email')))
      card.add('account', 'Sites', count(at(json, 'site_count')))
    },
    { refusesKey: true },
  )

  take(card, ['plan', 'limits'], accounts, (json) => {
    const teams = list(json)
    card.addList(
      'plan',
      teams.map((team): Entry => [
        str(at(team, 'name')) ?? str(at(team, 'slug')) ?? 'Team',
        [str(at(team, 'type_name')), str(at(team, 'billing_period'))]
          .filter(Boolean)
          .join(', billed '),
      ]),
    )
    card.addList(
      'limits',
      teams.flatMap((team): Entry[] => {
        const name = str(at(team, 'name')) ?? 'Team'
        const sites = at(team, 'capabilities', 'sites')
        const members = at(team, 'capabilities', 'collaborators')
        return [
          [`${name} · sites`, usedOf(at(sites, 'used'), at(sites, 'included'))],
          [`${name} · members`, usedOf(at(members, 'used'), at(members, 'included'))],
        ]
      }),
    )
  })
}
