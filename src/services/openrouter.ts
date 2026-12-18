import { money, num, str, when, yesNo } from '../format'
import { at } from '../http'
import { bearer, take, type CheckInput } from './kit'

const API = 'https://openrouter.ai/api/v1'

export async function check({ key, ask, card }: CheckInput): Promise<void> {
  const headers = bearer(key)
  const [own, credits] = await Promise.all([
    ask(`${API}/key`, { headers }),
    ask(`${API}/credits`, { headers }),
  ])

  take(
    card,
    ['account', 'usage', 'limits'],
    own,
    (json) => {
      const data = at(json, 'data')
      card.add('account', 'Key', str(at(data, 'label')))
      card.add('account', 'Free tier', yesNo(at(data, 'is_free_tier')))
      card.add('account', 'Management key', yesNo(at(data, 'is_management_key')))
      card.add('account', 'Key expires', when(at(data, 'expires_at')))
      card.add('usage', 'This key this month', money(at(data, 'usage_monthly')))
      card.add('usage', 'This key in all', money(at(data, 'usage')))
      const limit = num(at(data, 'limit'))
      card.add(
        'limits',
        'This key’s spending limit',
        limit === null ? 'None' : `${money(at(data, 'limit_remaining'))} left of ${money(limit)}`,
      )
      card.add('limits', 'Limit resets', str(at(data, 'limit_reset')))
      const free = at(data, 'free_model_daily_requests')
      if (free && typeof free === 'object') {
        card.add(
          'limits',
          'Free model requests today',
          `${num(at(free, 'used')) ?? 0} of ${num(at(free, 'limit')) ?? '?'}`,
        )
      }
    },
    { refusesKey: true },
  )

  if (!credits.ok && credits.reason === 'forbidden') {
    card.note('balance', 'Not allowed for this key: the account’s credits need a management key.')
  }
  take(card, 'balance', credits, (json) => {
    const total = num(at(json, 'data', 'total_credits'))
    const used = num(at(json, 'data', 'total_usage'))
    if (total !== null && used !== null) card.add('balance', 'Credits left', money(total - used))
    card.add('balance', 'Credits bought', money(total))
    card.add('balance', 'Credits used', money(used))
  })
}
