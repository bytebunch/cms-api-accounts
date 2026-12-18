import type { Entry } from '../card'
import { count, day, str } from '../format'
import { at, list } from '../http'
import { take, type CheckInput } from './kit'

export async function check({ key, ask, card }: CheckInput): Promise<void> {
  const answer = await ask('https://api.brevo.com/v3/account', { headers: { 'api-key': key } })
  // The answer also holds the SMTP login and the automation key: only these fields are read.
  take(
    card,
    ['account', 'plan', 'balance'],
    answer,
    (json) => {
      card.add('account', 'Email', str(at(json, 'email')))
      const name = [str(at(json, 'firstName')), str(at(json, 'lastName'))].filter(Boolean).join(' ')
      card.add('account', 'Name', name)
      card.add('account', 'Company', str(at(json, 'companyName')))
      const plans = list(json, 'plan')
      card.addList(
        'plan',
        plans.map((plan): Entry => [
          'Plan',
          [str(at(plan, 'type')), day(at(plan, 'endDate')) && `until ${day(at(plan, 'endDate'))}`]
            .filter(Boolean)
            .join(', '),
        ]),
      )
      card.addList(
        'balance',
        plans.map((plan): Entry => [
          `Credits (${str(at(plan, 'type')) ?? 'plan'})`,
          [count(at(plan, 'credits')), str(at(plan, 'creditsType'))].filter(Boolean).join(' '),
        ]),
      )
    },
    {
      refusesKey: true,
      refusedSays:
        'Brevo refused this key, or this server’s IP address isn’t on Brevo’s list of allowed addresses.',
    },
  )
}
