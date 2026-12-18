import { money, num, when } from '../format'
import { at } from '../http'
import { bearer, take, type CheckInput } from './kit'

export async function check({ key, ask, card }: CheckInput): Promise<void> {
  const answer = await ask('https://ai-gateway.vercel.sh/v1/credits', { headers: bearer(key) })
  take(
    card,
    'balance',
    answer,
    (json) => {
      card.add('balance', 'Credits left', money(at(json, 'balance')))
      card.add('balance', 'Used in all', money(at(json, 'total_used')))
      const pass = at(json, 'token_pass')
      if (pass && typeof pass === 'object' && num(at(pass, 'granted')) !== null) {
        card.add(
          'balance',
          'Token pass left',
          `${money(at(pass, 'remaining'))} of ${money(at(pass, 'granted'))}`,
        )
        card.add('balance', 'Token pass resets', when(at(pass, 'resets_at')))
      }
    },
    { refusesKey: true },
  )
}
