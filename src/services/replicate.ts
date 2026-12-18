import { str } from '../format'
import { at } from '../http'
import { bearer, take, type CheckInput } from './kit'

export async function check({ key, ask, card }: CheckInput): Promise<void> {
  const answer = await ask('https://api.replicate.com/v1/account', { headers: bearer(key) })
  take(
    card,
    'account',
    answer,
    (json) => {
      card.add('account', 'Username', str(at(json, 'username')))
      card.add('account', 'Name', str(at(json, 'name')))
      card.add('account', 'Type', str(at(json, 'type')))
      card.add('account', 'GitHub', str(at(json, 'github_url')))
    },
    { refusesKey: true },
  )
}
