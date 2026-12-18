/** Values in words, the same way on every card. */

/** A number from a JSON value that may be a number or a numeric string; `null` for anything else. */
export function num(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(value.trim())) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

/** A string from a JSON value, trimmed; `null` for anything that isn't a non-empty string. */
export function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

/** A whole count, with thousands separated: `1,234,567`. */
export function count(value: unknown): string | null {
  const n = num(value)
  return n === null ? null : Math.round(n).toLocaleString('en-US')
}

/** An amount of money in its currency: `$12.34`, `€5.00`, or `12.34 CNY` where the code is unknown. */
export function money(amount: unknown, currency = 'USD'): string | null {
  const n = num(amount)
  if (n === null) return null
  const code = currency.trim().toUpperCase()
  if (/^[A-Z]{3}$/.test(code)) {
    try {
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: code,
        maximumFractionDigits: Math.abs(n) < 1 && n !== 0 ? 4 : 2,
      }).format(n)
    } catch {
      // A code Intl doesn't know: said as written.
    }
  }
  return `${n.toFixed(2)} ${code}`
}

/** Cents, as some services report money (decimal strings included), in dollars of that currency. */
export function cents(amount: unknown, currency = 'USD'): string | null {
  const n = num(amount)
  return n === null ? null : money(n / 100, currency)
}

/**
 * A point in time from an ISO string, an RFC 2822 one (`Thu, 30 Jul 2015 20:00:00 +0000`), Unix
 * seconds or Unix milliseconds: `2026-12-18 10:20 UTC`.
 */
export function when(value: unknown): string | null {
  let date: Date | null = null
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) date = new Date(value)
  else if (typeof value === 'string' && RFC_2822.test(value)) date = new Date(value)
  else {
    const n = num(value)
    if (n !== null && n > 0) date = new Date(n > 1e12 ? n : n * 1000)
  }
  if (!date || Number.isNaN(date.getTime())) return null
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

const RFC_2822 = /^[A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} [+-]\d{4}$/

/** A day from an ISO string or Unix time: `2026-12-18`. */
export function day(value: unknown): string | null {
  return when(value)?.slice(0, 10) ?? null
}

/** `used of limit`, with what is left: `12,000 of 100,000 (88,000 left)`. */
export function usedOf(used: unknown, limit: unknown): string | null {
  const u = num(used)
  const l = num(limit)
  if (u === null && l === null) return null
  if (l === null) return count(u)
  if (u === null) return `limit ${count(l)}`
  return `${count(u)} of ${count(l)} (${count(Math.max(0, l - u))} left)`
}

/** A yes or no. */
export function yesNo(value: unknown): string | null {
  return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : null
}

/** The first moment of this month, in UTC: where "this month so far" starts. */
export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}

/** `YYYY-MM-DD` of a date, in UTC. */
export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** A key as shown: only its last four characters. */
export function keyHint(key: string): string {
  const tail = key.trim().slice(-4)
  return key.trim().length > 8 ? `…${tail}` : '…'
}
