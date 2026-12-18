import type { CardBuilder, Section } from '../card'
import type { Answer, Ask } from '../http'

/** A field the check form asks for, besides the key. */
export interface ServiceField {
  name: 'accountSid' | 'region' | 'accountId'
  label: string
  /** Choices, for a select. */
  options?: { value: string; label: string }[]
  required: boolean
  /** What a valid value looks like; anything else is refused before any call. */
  pattern: RegExp
  help: string
}

export interface CheckInput {
  key: string
  values: Readonly<Record<string, string>>
  now: Date
  ask: Ask
  card: CardBuilder
}

/** One service: what the form asks for, what its card can show, and how it asks. */
export interface ServiceModule {
  check(input: CheckInput): Promise<void>
}

/** Ends a check with a reason in words, shown in place of the card. Never holds the key. */
export class CheckStopped extends Error {
  override name = 'CheckStopped'
}

/** Thrown where the service refuses the key itself: the whole check fails, saying so. */
export class KeyRefused extends CheckStopped {
  override name = 'KeyRefused'
}

/**
 * Fills a section from an answer, or notes why it can't: a 403 is "not allowed for this key", a
 * 404, a slow-down or a failure is said in words. A 401 refuses the key: on the first call it ends
 * the check (`refusesKey`), on a later one it is that section's note.
 */
export function take(
  card: CardBuilder,
  sections: Section | readonly Section[],
  answer: Answer,
  fill: (json: unknown, headers: Headers) => void,
  { refusesKey = false, refusedSays }: { refusesKey?: boolean; refusedSays?: string } = {},
): boolean {
  const all = typeof sections === 'string' ? [sections] : sections
  if (answer.ok) {
    fill(answer.json, answer.headers)
    return true
  }
  if (answer.reason === 'refused' && refusesKey) throw new KeyRefused(refusedSays ?? answer.detail)
  for (const section of all) card.note(section, answer.detail)
  return false
}

/** `Authorization: Bearer <key>`. */
export const bearer = (key: string) => ({ authorization: `Bearer ${key}` })

/** HTTP Basic, as Twilio and Mailgun take a key. */
export const basic = (user: string, password: string) => ({
  authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`,
})

/** Query string of plain pairs, `[]` names repeated for each value. */
export function query(params: Record<string, string | readonly string[] | undefined>): string {
  const search = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined) continue
    for (const each of typeof value === 'string' ? [value] : value) search.append(name, each)
  }
  return search.toString()
}
