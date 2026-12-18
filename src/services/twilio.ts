import type { Entry } from '../card'
import { count, money, num, str, when } from '../format'
import { at, list } from '../http'
import { basic, take, type CheckInput } from './kit'

const API = 'https://api.twilio.com/2010-04-01/Accounts'
/** This month's usage shown by category: the top of Twilio's tree, so nothing is counted twice. */
const CATEGORIES = [
  'calls',
  'sms',
  'mms',
  'phonenumbers',
  'recordings',
  'transcriptions',
  'lookups',
  'conversations',
  'wireless',
]

export async function check({ key, values, ask, card }: CheckInput): Promise<void> {
  const sid = values.accountSid ?? ''
  const path = `${API}/${encodeURIComponent(sid)}`
  const headers = basic(sid, key)
  const [account, balance, usage] = await Promise.all([
    ask(`${path}.json`, { headers }),
    ask(`${path}/Balance.json`, { headers }),
    ask(`${path}/Usage/Records/ThisMonth.json?PageSize=1000`, { headers }),
  ])

  // The account's answer holds its Auth Token too: only these fields are read from it.
  take(
    card,
    'account',
    account,
    (json) => {
      card.add('account', 'Name', str(at(json, 'friendly_name')))
      card.add('account', 'Status', str(at(json, 'status')))
      card.add('account', 'Type', str(at(json, 'type')))
      card.add('account', 'Opened', when(at(json, 'date_created')))
    },
    { refusesKey: true, refusedSays: 'Twilio refused this Account SID and Auth Token.' },
  )

  take(card, 'balance', balance, (json) => {
    card.add('balance', 'Balance', money(at(json, 'balance'), str(at(json, 'currency')) ?? 'USD'))
  })

  take(card, 'usage', usage, (json) => {
    const records = list(json, 'usage_records')
    const total = records.find((record) => at(record, 'category') === 'totalprice')
    if (total) {
      card.add(
        'usage',
        'Spent this month',
        money(at(total, 'price'), str(at(total, 'price_unit')) ?? 'USD'),
      )
    }
    card.addList(
      'usage',
      records
        .filter((record) => CATEGORIES.includes(str(at(record, 'category')) ?? ''))
        .filter(
          (record) =>
            (num(at(record, 'count')) ?? 0) !== 0 || (num(at(record, 'price')) ?? 0) !== 0,
        )
        .map((record): Entry => [
          str(at(record, 'description')) ?? str(at(record, 'category')) ?? 'Usage',
          `${count(at(record, 'count'))} ${str(at(record, 'count_unit')) ?? ''}, ${money(at(record, 'price'), str(at(record, 'price_unit')) ?? 'USD')}`,
        ]),
    )
  })
}
