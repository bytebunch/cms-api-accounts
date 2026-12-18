import { NOTES, type Section } from '../card'
import { count, day, isoDay, monthStart, num, str } from '../format'
import { at, list, type Answer } from '../http'
import { bearer, take, type CheckInput } from './kit'

const API = 'https://api.sendgrid.com/v3'

/** What a key's scopes allow it to read, and which sections that fills. */
const READS = {
  email: { scope: 'user.email.read', sections: ['account'] },
  profile: { scope: 'user.profile.read', sections: ['account'] },
  account: { scope: 'user.account.read', sections: ['plan'] },
  credits: { scope: 'user.credits.read', sections: ['balance'] },
  stats: { scope: 'stats.read', sections: ['usage'] },
} as const satisfies Record<string, { scope: string; sections: readonly Section[] }>

export async function check({ key, now, ask, card }: CheckInput): Promise<void> {
  const headers = bearer(key)
  // Every key may read its own scopes: the rest is asked only where they allow it.
  const scopes = await ask(`${API}/scopes`, { headers })
  let allowed = new Set<string>()
  take(
    card,
    ['account', 'limits'],
    scopes,
    (json, answerHeaders) => {
      allowed = new Set(list(json, 'scopes').filter((scope) => typeof scope === 'string'))
      card.add('account', 'Key permissions', count(allowed.size))
      const limit = num(answerHeaders.get('x-ratelimit-limit'))
      const left = num(answerHeaders.get('x-ratelimit-remaining'))
      if (limit !== null)
        card.add('limits', 'API calls', `${count(left)} of ${count(limit)} left this window`)
    },
    { refusesKey: true },
  )

  const asked = (name: keyof typeof READS, url: string): Promise<Answer | null> => {
    if (allowed.has(READS[name].scope)) return ask(url, { headers })
    for (const section of READS[name].sections) card.note(section, NOTES.notAllowed)
    return Promise.resolve(null)
  }
  const [email, profile, account, credits, stats] = await Promise.all([
    asked('email', `${API}/user/email`),
    asked('profile', `${API}/user/profile`),
    asked('account', `${API}/user/account`),
    asked('credits', `${API}/user/credits`),
    asked('stats', `${API}/stats?start_date=${isoDay(monthStart(now))}&aggregated_by=month`),
  ])

  if (email)
    take(card, 'account', email, (json) => card.add('account', 'Email', str(at(json, 'email'))))
  if (profile) {
    take(card, 'account', profile, (json) => {
      const name = [str(at(json, 'first_name')), str(at(json, 'last_name'))]
        .filter(Boolean)
        .join(' ')
      card.add('account', 'Name', name)
      card.add('account', 'Company', str(at(json, 'company')))
    })
  }
  if (account) {
    take(card, 'plan', account, (json) => {
      card.add('plan', 'Account', str(at(json, 'type')))
      card.add(
        'plan',
        'Reputation',
        num(at(json, 'reputation')) === null ? null : `${at(json, 'reputation')}%`,
      )
    })
  }
  if (credits) {
    take(card, 'balance', credits, (json) => {
      card.add(
        'balance',
        'Emails left',
        `${count(at(json, 'remain'))} of ${count(at(json, 'total'))}`,
      )
      card.add('balance', 'Emails used', count(at(json, 'used')))
      card.add('balance', 'Overage', count(at(json, 'overage')))
      card.add('balance', 'Resets', day(at(json, 'next_reset')))
      card.add('balance', 'Reset every', str(at(json, 'reset_frequency')))
    })
  }
  if (stats) {
    take(card, 'usage', stats, (json) => {
      const sum = (metric: string) =>
        list(json)
          .flatMap((row) => list(row, 'stats'))
          .reduce<number>((total, stat) => total + (num(at(stat, 'metrics', metric)) ?? 0), 0)
      card.add('usage', 'Requests', count(sum('requests')))
      card.add('usage', 'Delivered', count(sum('delivered')))
      card.add('usage', 'Bounces', count(sum('bounces')))
      card.add('usage', 'Spam reports', count(sum('spam_reports')))
    })
  }
}
