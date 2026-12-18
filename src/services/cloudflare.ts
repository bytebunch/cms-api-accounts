import type { Entry } from '../card'
import { count, day, money, str, yesNo } from '../format'
import { at, list } from '../http'
import { bearer, CheckStopped, take, type CheckInput } from './kit'

const API = 'https://api.cloudflare.com/client/v4'

/** Account-owned tokens start so; they verify under their account, not the user. */
export const isAccountToken = (key: string) => key.startsWith('cfat_')

export async function check({ key, values, ask, card }: CheckInput): Promise<void> {
  const headers = bearer(key)
  const given = values.accountId ?? ''
  const accountToken = isAccountToken(key)
  if (accountToken && !given) {
    throw new CheckStopped(
      'An account token (cfat_…) needs its account ID: add it and check again.',
    )
  }

  const verify = await ask(
    accountToken
      ? `${API}/accounts/${encodeURIComponent(given)}/tokens/verify`
      : `${API}/user/tokens/verify`,
    { headers },
  )
  take(
    card,
    ['account', 'limits'],
    verify,
    (json, answerHeaders) => {
      card.add('account', 'Token', str(at(json, 'result', 'status')))
      card.add('account', 'Token expires', day(at(json, 'result', 'expires_on')) ?? 'Never')
      card.add('limits', 'API calls', rateLimit(answerHeaders))
    },
    { refusesKey: true },
  )

  const [user, accounts] = await Promise.all([
    accountToken ? null : ask(`${API}/user`, { headers }),
    ask(`${API}/accounts?per_page=20`, { headers }),
  ])
  if (user) {
    take(card, 'account', user, (json) => {
      const it = at(json, 'result')
      card.add('account', 'Email', str(at(it, 'email')))
      const name = [str(at(it, 'first_name')), str(at(it, 'last_name'))].filter(Boolean).join(' ')
      card.add('account', 'Name', name)
      card.add('account', 'Two-factor sign-in', yesNo(at(it, 'two_factor_authentication_enabled')))
      if (at(it, 'suspended') === true) card.add('account', 'Suspended', 'Yes')
    })
  }
  const accountList = accounts.ok ? list(accounts.json, 'result') : []
  take(card, 'account', accounts, () => {
    card.addList(
      'account',
      accountList.map((account): Entry => [
        'Account',
        `${str(at(account, 'name')) ?? 'Unnamed'} (${str(at(account, 'type')) ?? 'standard'})`,
      ]),
    )
  })

  const accountId = given || str(at(accountList[0], 'id'))
  if (!accountId) {
    for (const section of ['plan', 'balance'] as const) {
      card.note(section, 'No account found for this token: add the account ID.')
    }
    return
  }
  const path = `${API}/accounts/${encodeURIComponent(accountId)}`
  const [subscriptions, billing] = await Promise.all([
    ask(`${path}/subscriptions`, { headers }),
    ask(`${path}/billing/profile`, { headers }),
  ])
  take(card, 'plan', subscriptions, (json) => {
    card.addList(
      'plan',
      list(json, 'result').map((plan): Entry => [
        str(at(plan, 'rate_plan', 'public_name')) ?? str(at(plan, 'rate_plan', 'id')) ?? 'Plan',
        [
          money(at(plan, 'price'), str(at(plan, 'currency')) ?? 'USD'),
          str(at(plan, 'frequency')),
          str(at(plan, 'state')),
        ]
          .filter(Boolean)
          .join(', '),
      ]),
    )
  })
  // The profile also holds the card on file: only these three fields are read from it.
  take(card, 'balance', billing, (json) => {
    const it = at(json, 'result')
    card.add('balance', 'Balance', money(at(it, 'balance')))
    card.add('balance', 'Next bill', day(at(it, 'next_bill_date')))
    card.add('balance', 'Account type', str(at(it, 'account_type')))
  })
}

/** `1,199 of 1,200 left per 5 minutes`, from Cloudflare's `Ratelimit` headers. */
export function rateLimit(headers: Headers): string | null {
  const policy = headers.get('ratelimit-policy') ?? ''
  const state = headers.get('ratelimit') ?? ''
  const limit = /\bq=(\d+)/.exec(policy)?.[1]
  const window = /\bw=(\d+)/.exec(policy)?.[1]
  const left = /\br=(\d+)/.exec(state)?.[1]
  if (!limit || !window) return null
  const per = Number(window) % 60 === 0 ? `${Number(window) / 60} minutes` : `${window} seconds`
  return left ? `${count(left)} of ${count(limit)} left per ${per}` : `${count(limit)} per ${per}`
}
