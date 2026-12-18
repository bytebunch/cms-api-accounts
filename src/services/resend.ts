import type { Entry } from '../card'
import { count, num, str, when } from '../format'
import { at } from '../http'
import { bearer, take, type CheckInput } from './kit'

/** Counted things besides emails, each `{ used, limit }` where Resend gives it. */
const OTHERS = ['domains', 'contacts', 'segments', 'broadcasts', 'automation_runs', 'ai_credits']

export async function check({ key, ask, card }: CheckInput): Promise<void> {
  const answer = await ask('https://api.resend.com/usage', { headers: bearer(key) })
  if (!answer.ok && answer.reason === 'forbidden') {
    for (const section of ['usage', 'limits'] as const) {
      card.note(section, 'Not allowed for this key: usage needs a full-access key.')
    }
  }
  take(
    card,
    ['usage', 'limits'],
    answer,
    (json) => {
      for (const [period, label] of [
        ['daily', 'Emails today'],
        ['monthly', 'Emails this month'],
      ] as const) {
        const it = at(json, 'emails', period)
        if (!it || typeof it !== 'object') continue
        card.add('usage', label, capped(at(it, 'used'), at(it, 'limit')))
        card.add('usage', `${label}: resets`, when(at(it, 'resets_at')))
      }
      card.addList(
        'limits',
        OTHERS.map((name): Entry => {
          const it = at(json, name)
          return [
            name.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase()),
            it && typeof it === 'object' ? capped(at(it, 'used'), at(it, 'limit')) : null,
          ]
        }),
      )
      const rate = at(json, 'rate_limit')
      if (num(at(rate, 'limit')) !== null) {
        card.add(
          'limits',
          'API calls',
          `${count(at(rate, 'limit'))} per ${str(at(rate, 'duration')) ?? 'second'}`,
        )
      }
    },
    { refusesKey: true },
  )
}

/** `120 of 3,000`, or `120 (no cap)` where the limit is `null`. */
function capped(used: unknown, limit: unknown): string | null {
  if (num(used) === null) return null
  return limit === null ? `${count(used)} (no cap)` : `${count(used)} of ${count(limit)}`
}
