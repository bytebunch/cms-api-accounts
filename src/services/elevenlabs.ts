import { count, money, str, usedOf, when } from '../format'
import { at } from '../http'
import { take, type CheckInput } from './kit'

const API = 'https://api.elevenlabs.io/v1'

export async function check({ key, ask, card }: CheckInput): Promise<void> {
  const headers = { 'xi-api-key': key }
  const [user, subscription] = await Promise.all([
    ask(`${API}/user`, { headers }),
    ask(`${API}/user/subscription`, { headers }),
  ])
  // A key limited to other endpoints may still read the subscription: refused only if both are.
  const refusesKey = !user.ok && user.reason === 'refused' && !subscription.ok

  take(
    card,
    'account',
    user,
    (json) => {
      card.add('account', 'Email', str(at(json, 'email')))
      card.add('account', 'Name', str(at(json, 'first_name')))
      card.add('account', 'User ID', str(at(json, 'user_id')))
      card.add('account', 'Seat', str(at(json, 'seat_type')))
    },
    { refusesKey },
  )

  take(card, ['plan', 'usage', 'limits'], subscription, (json) => {
    card.add('plan', 'Tier', str(at(json, 'tier')))
    card.add('plan', 'Status', str(at(json, 'status')))
    card.add('plan', 'Billed', str(at(json, 'billing_period')))
    card.add(
      'usage',
      'Characters',
      usedOf(at(json, 'character_count'), at(json, 'character_limit')),
    )
    card.add('usage', 'Characters reset', when(at(json, 'next_character_count_reset_unix')))
    const overage = at(json, 'current_overage')
    if (overage && typeof overage === 'object') {
      card.add(
        'usage',
        'Overage',
        money(at(overage, 'amount'), str(at(overage, 'currency')) ?? 'USD'),
      )
    }
    card.add('limits', 'Characters a month', count(at(json, 'character_limit')))
    card.add('limits', 'Voice slots', usedOf(at(json, 'voice_slots_used'), at(json, 'voice_limit')))
  })
}
