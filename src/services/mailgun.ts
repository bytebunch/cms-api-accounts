import { count, str, usedOf, yesNo } from '../format'
import { at } from '../http'
import { basic, KeyRefused, take, type CheckInput } from './kit'

const HOSTS: Record<string, string> = {
  us: 'https://api.mailgun.net',
  eu: 'https://api.eu.mailgun.net',
}

export async function check({ key, values, ask, card }: CheckInput): Promise<void> {
  const host = HOSTS[values.region ?? 'us'] ?? HOSTS.us!
  const headers = basic('api', key)
  const [me, limit] = await Promise.all([
    ask(`${host}/v5/users/me`, { headers }),
    ask(`${host}/v5/accounts/limit/custom/monthly`, { headers }),
  ])
  // A key of the other region is refused too, so the region is named.
  if (!me.ok && me.reason === 'refused' && !limit.ok && limit.reason === 'refused') {
    throw new KeyRefused('Mailgun refused this key: check that the region is the account’s.')
  }

  if (
    !me.ok &&
    (me.reason === 'not-found' || me.reason === 'forbidden' || me.reason === 'refused')
  ) {
    card.note(
      'account',
      'Not available for this kind of key: only a user’s own key reads its owner.',
    )
  }
  take(card, 'account', me, (json) => {
    card.add('account', 'Name', str(at(json, 'name')))
    card.add('account', 'Email', str(at(json, 'email')))
    card.add('account', 'Role', str(at(json, 'role')))
    card.add('account', 'Two-factor sign-in', yesNo(at(json, 'tfa_enabled')))
  })

  take(card, 'limits', limit, (json) => {
    const used = at(json, 'current') ?? at(json, 'count') ?? at(json, 'used')
    card.add('limits', 'Emails this month', usedOf(used, at(json, 'limit')))
    if (used === undefined) card.add('limits', 'Monthly limit', count(at(json, 'limit')))
  })
}
