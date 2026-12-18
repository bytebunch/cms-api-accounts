import type { Logger, SafeFetch } from '@otwdesign/sdk'
import { CardBuilder, type Card, type Section } from './card'
import { asker } from './http'
import { checkRecipe, recipeSections, type Recipe } from './recipes'
import { serviceById, type ServiceInfo } from './services'
import { CheckStopped, type CheckInput } from './services/kit'

/** How long a whole check may take, every call of it together. */
export const CHECK_TIMEOUT_MS = 30_000
/** The longest key taken: tokens of every service here are far shorter. */
export const MAX_KEY = 4096
const CUSTOM = 'custom:'

/** What a check runs: a built-in service, or a recipe of the owner's. */
export interface Target {
  id: string
  label: string
  offers: readonly Section[]
  fields: ServiceInfo['fields']
  run: (input: CheckInput) => Promise<void>
}

export class InputError extends Error {
  override name = 'InputError'
}

export const customId = (recipeId: string) => `${CUSTOM}${recipeId}`
export const recipeIdOf = (serviceId: string) =>
  serviceId.startsWith(CUSTOM) ? serviceId.slice(CUSTOM.length) : null

/** The service or recipe a form named, or an `InputError`. */
export async function targetFor(
  serviceId: string,
  recipe: (id: string) => Promise<Recipe | null>,
): Promise<Target> {
  const recipeId = recipeIdOf(serviceId)
  if (recipeId !== null) {
    const found = /^[0-9a-f-]{36}$/.test(recipeId) ? await recipe(recipeId) : null
    if (!found) throw new InputError('That custom service no longer exists.')
    return {
      id: serviceId,
      label: found.name,
      offers: recipeSections(found),
      fields: [],
      run: (input) => checkRecipe(found, input),
    }
  }
  const service = serviceById(serviceId)
  if (!service) throw new InputError('Choose a service.')
  return {
    id: service.id,
    label: service.label,
    offers: service.offers,
    fields: service.fields,
    run: async (input) => (await service.load()).check(input),
  }
}

/** The key as sent: trimmed, one line of printable characters. */
export function cleanKey(input: unknown): string {
  const key = typeof input === 'string' ? input.trim() : ''
  if (key === '') throw new InputError('Enter the key.')
  if (key.length > MAX_KEY) throw new InputError('That key is too long.')
  if (!/^[\x21-\x7e]+$/.test(key)) {
    throw new InputError('A key is one line of letters, digits and symbols, without spaces.')
  }
  return key
}

/** The service's own fields from a form, each as its pattern allows; others are dropped. */
export function cleanValues(
  target: Target,
  read: (name: string) => unknown,
): Record<string, string> {
  const values: Record<string, string> = {}
  for (const field of target.fields) {
    const raw = read(field.name)
    const value = typeof raw === 'string' ? raw.trim() : ''
    if (value === '') {
      if (field.required) throw new InputError(`Enter the ${field.label}.`)
      continue
    }
    if (!field.pattern.test(value)) throw new InputError(`That ${field.label} doesn’t look right.`)
    values[field.name] = value
  }
  return values
}

export type Outcome =
  { card: Card; error: null; refused: false } | { card: null; error: string; refused: boolean }

export interface RunOptions {
  key: string
  values: Record<string, string>
  fetch: SafeFetch
  logger: Logger
  userAgent: string
  now?: Date
  /** Tests' shorter limits; the defaults are `CALL_TIMEOUT_MS` and `CHECK_TIMEOUT_MS`. */
  timeouts?: { callMs: number; checkMs: number }
}

/** Runs a check. Never throws: a failure is an outcome in words, and never holds the key. */
export async function runCheck(target: Target, options: RunOptions): Promise<Outcome> {
  const { key, values, fetch, logger, userAgent } = options
  const card = new CardBuilder(target.offers)
  const ask = asker(fetch, {
    overall: AbortSignal.timeout(options.timeouts?.checkMs ?? CHECK_TIMEOUT_MS),
    callTimeoutMs: options.timeouts?.callMs,
    userAgent,
  })
  try {
    await target.run({ key, values, now: options.now ?? new Date(), ask, card })
  } catch (error) {
    if (error instanceof CheckStopped) {
      return {
        card: null,
        error: withoutKey(error.message, key),
        refused: error.name === 'KeyRefused',
      }
    }
    // Not the error itself: a service's own code could have put the key in it.
    logger.error('API Accounts: a check failed', {
      service: target.id,
      error: error instanceof Error ? error.name : typeof error,
    })
    return { card: null, error: 'The check failed: see the server’s log.', refused: false }
  }
  return { card: scrubbed(card.build(target.id, target.label), key), error: null, refused: false }
}

/** A last guard: the key, anywhere a service echoed it into a card, is blanked. */
export function scrubbed(card: Card, key: string): Card {
  const sections = Object.fromEntries(
    Object.entries(card.sections).map(([name, section]) => [
      name,
      {
        items: section.items.map((item) => ({
          label: withoutKey(item.label, key),
          value: withoutKey(item.value, key),
        })),
        note: section.note === null ? null : withoutKey(section.note, key),
      },
    ]),
  ) as Card['sections']
  return { ...card, label: withoutKey(card.label, key), sections }
}

function withoutKey(text: string, key: string): string {
  return key.length >= 8 && text.includes(key) ? text.replaceAll(key, '[the key]') : text
}
