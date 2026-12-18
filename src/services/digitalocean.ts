import { count, money, str, when, yesNo } from '../format'
import { at } from '../http'
import { bearer, take, type CheckInput } from './kit'

const API = 'https://api.digitalocean.com/v2'

export async function check({ key, ask, card }: CheckInput): Promise<void> {
  const headers = bearer(key)
  const [account, balance] = await Promise.all([
    ask(`${API}/account`, { headers }),
    ask(`${API}/customers/my/balance`, { headers }),
  ])

  take(
    card,
    ['account', 'limits'],
    account,
    (json) => {
      const it = at(json, 'account')
      card.add('account', 'Email', str(at(it, 'email')))
      card.add('account', 'Email verified', yesNo(at(it, 'email_verified')))
      card.add('account', 'Team', str(at(it, 'team', 'name')))
      card.add('account', 'Status', str(at(it, 'status')))
      card.add('account', 'Status message', str(at(it, 'status_message')))
      card.add('limits', 'Droplets', count(at(it, 'droplet_limit')))
      card.add('limits', 'Reserved IPs', count(at(it, 'floating_ip_limit')))
      card.add('limits', 'Volumes', count(at(it, 'volume_limit')))
    },
    { refusesKey: true },
  )

  take(card, ['usage', 'balance'], balance, (json) => {
    card.add('usage', 'Usage this month', money(at(json, 'month_to_date_usage')))
    card.add('balance', 'Month to date', money(at(json, 'month_to_date_balance')))
    card.add('balance', 'Account balance', money(at(json, 'account_balance')))
    card.add('balance', 'As of', when(at(json, 'generated_at')))
  })
}
