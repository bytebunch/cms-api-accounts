import type { Entry } from '../card'
import { money, str, yesNo } from '../format'
import { at, list } from '../http'
import { bearer, take, type CheckInput } from './kit'

export async function check({ key, ask, card }: CheckInput): Promise<void> {
  const answer = await ask('https://api.deepseek.com/user/balance', { headers: bearer(key) })
  take(
    card,
    'balance',
    answer,
    (json) => {
      card.add('balance', 'Can make calls', yesNo(at(json, 'is_available')))
      for (const info of list(json, 'balance_infos')) {
        const currency = str(at(info, 'currency')) ?? 'USD'
        const rows: Entry[] = [
          [`Balance (${currency})`, money(at(info, 'total_balance'), currency)],
          [`Granted (${currency})`, money(at(info, 'granted_balance'), currency)],
          [`Topped up (${currency})`, money(at(info, 'topped_up_balance'), currency)],
        ]
        card.addList('balance', rows)
      }
    },
    { refusesKey: true },
  )
}
