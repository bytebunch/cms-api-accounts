import { SECTIONS, type Section } from './card'
import { count } from './format'
import { take, basic, bearer, type CheckInput } from './services/kit'

/**
 * A service of the owner's own: up to five GET requests, the key sent the same way in each, and
 * the fields of each answer to show. Saved as written here, without any key.
 */
export interface Recipe {
  id: string
  name: string
  auth: RecipeAuth
  /** Headers sent with every request besides the key, such as an API version. */
  headers: RecipeHeader[]
  requests: RecipeRequest[]
}

export type RecipeAuth =
  | { type: 'bearer' }
  | { type: 'header'; name: string }
  /** `user` empty: the key is the user name and the password is empty, as Stripe takes it. */
  | { type: 'basic'; user: string }

export interface RecipeHeader {
  name: string
  value: string
}

export interface RecipeRequest {
  url: string
  fields: RecipeField[]
}

export interface RecipeField {
  label: string
  /** `data.balance`, `items[0].used`. */
  path: string
  section: Section
}

export const RECIPE_LIMITS = {
  recipes: 20,
  requests: 5,
  fieldsPerRequest: 20,
  headers: 5,
  name: 80,
  label: 80,
  path: 200,
  url: 2000,
  headerValue: 500,
} as const

/** Headers a recipe may not set: the connection's own, and ones that would carry other secrets. */
const RESERVED_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'keep-alive',
  'upgrade',
  'te',
  'trailer',
  'cookie',
  'proxy-authorization',
  'proxy-connection',
])
const HEADER_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/
/** Printable ASCII, no line breaks: a header value can't smuggle another header. */
const HEADER_VALUE = /^[\x20-\x7e]*$/
const PATH_SEGMENT = /^([^.[\]]+)((?:\[\d{1,4}\])*)$/

export class RecipeError extends Error {
  override name = 'RecipeError'
}

/** Checks a recipe from the editor, and returns it clean, or throws a `RecipeError` in words. */
export function validateRecipe(input: unknown, id: string): Recipe {
  const it = (input ?? {}) as Record<string, unknown>
  const name = text(it.name, 'The name', RECIPE_LIMITS.name)
  const auth = validateAuth(it.auth)
  const headers = arrayOf(it.headers, 'headers').map((header, index) => {
    const h = (header ?? {}) as Record<string, unknown>
    const headerName = text(h.name, `Header ${index + 1}’s name`, 64)
    checkHeaderName(headerName, `Header ${index + 1}`)
    if (auth.type === 'header' && headerName.toLowerCase() === auth.name.toLowerCase()) {
      throw new RecipeError(`Header ${index + 1} is the one the key is sent in.`)
    }
    if (headerName.toLowerCase() === 'authorization' && auth.type !== 'header') {
      throw new RecipeError(`Header ${index + 1}: the key is already sent in Authorization.`)
    }
    const value = typeof h.value === 'string' ? h.value.trim() : ''
    if (value.length > RECIPE_LIMITS.headerValue || !HEADER_VALUE.test(value)) {
      throw new RecipeError(`Header ${index + 1}’s value must be plain text on one line.`)
    }
    return { name: headerName, value }
  })
  if (headers.length > RECIPE_LIMITS.headers) {
    throw new RecipeError(`At most ${RECIPE_LIMITS.headers} other headers.`)
  }
  const requests = arrayOf(it.requests, 'requests').map((request, index) =>
    validateRequest(request, index + 1),
  )
  if (requests.length === 0) throw new RecipeError('Add at least one request.')
  if (requests.length > RECIPE_LIMITS.requests) {
    throw new RecipeError(`At most ${RECIPE_LIMITS.requests} requests.`)
  }
  return { id, name, auth, headers, requests }
}

function validateAuth(input: unknown): RecipeAuth {
  const it = (input ?? {}) as Record<string, unknown>
  if (it.type === 'bearer') return { type: 'bearer' }
  if (it.type === 'header') {
    const name = text(it.name, 'The key’s header', 64)
    checkHeaderName(name, 'The key’s header')
    return { type: 'header', name }
  }
  if (it.type === 'basic') {
    const user = typeof it.user === 'string' ? it.user.trim() : ''
    if (user.length > 200 || user.includes(':') || !HEADER_VALUE.test(user)) {
      throw new RecipeError('The user name must be plain text without a colon.')
    }
    return { type: 'basic', user }
  }
  throw new RecipeError('Choose how the key is sent.')
}

function checkHeaderName(name: string, what: string): void {
  if (!HEADER_NAME.test(name) || RESERVED_HEADERS.has(name.toLowerCase())) {
    throw new RecipeError(`${what} isn’t a header name that can be used.`)
  }
}

function validateRequest(input: unknown, number: number): RecipeRequest {
  const it = (input ?? {}) as Record<string, unknown>
  const url = validateUrl(it.url, number)
  const fields = arrayOf(it.fields, 'fields').map((field, index) => {
    const f = (field ?? {}) as Record<string, unknown>
    const where = `Request ${number}, field ${index + 1}`
    const path = text(f.path, `${where}’s path`, RECIPE_LIMITS.path)
    parsePath(path, where)
    const section = SECTIONS.find((each) => each === f.section)
    if (!section) throw new RecipeError(`${where}: choose its section.`)
    return { label: text(f.label, `${where}’s label`, RECIPE_LIMITS.label), path, section }
  })
  if (fields.length === 0)
    throw new RecipeError(`Request ${number}: add at least one field to show.`)
  if (fields.length > RECIPE_LIMITS.fieldsPerRequest) {
    throw new RecipeError(`Request ${number}: at most ${RECIPE_LIMITS.fieldsPerRequest} fields.`)
  }
  return { url, fields }
}

/**
 * An https address with no user name or password in it. Where it leads is checked again when it
 * is asked: the CMS's guarded fetch refuses private and local addresses.
 */
function validateUrl(input: unknown, number: number): string {
  const raw = text(input, `Request ${number}’s address`, RECIPE_LIMITS.url)
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new RecipeError(`Request ${number}’s address isn’t a web address.`)
  }
  if (url.protocol !== 'https:') {
    throw new RecipeError(`Request ${number}’s address must start with https://.`)
  }
  if (url.username || url.password) {
    throw new RecipeError(`Request ${number}’s address can’t hold a user name or password.`)
  }
  return url.toString()
}

/** A path's steps: `items[0].used` is `['items', 0, 'used']`. */
export function parsePath(path: string, where = 'The path'): (string | number)[] {
  const steps: (string | number)[] = []
  const parts = path.split('.')
  if (parts.length > 20) throw new RecipeError(`${where} is too deep.`)
  for (const part of parts) {
    const match = PATH_SEGMENT.exec(part.trim())
    if (!match)
      throw new RecipeError(`${where} isn’t a path such as data.balance or items[0].used.`)
    steps.push(match[1]!)
    for (const index of match[2]!.matchAll(/\[(\d+)\]/g)) steps.push(Number(index[1]))
  }
  return steps
}

/** The value at a path, reading only an answer's own properties: never one a prototype gives. */
export function readPath(json: unknown, path: string): unknown {
  let value: unknown = json
  for (const step of parsePath(path)) {
    if (typeof step === 'number') {
      if (!Array.isArray(value) || step >= value.length) return undefined
      value = value[step]
    } else {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
      if (!Object.hasOwn(value, step)) return undefined
      value = (value as Record<string, unknown>)[step]
    }
  }
  return value
}

/** A value as the card shows it: numbers grouped, a list by its length, an object as JSON. */
export function shown(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? count(value)
      : value.toLocaleString('en-US', { maximumFractionDigits: 6 })
  }
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (Array.isArray(value)) return `${count(value.length)} items`
  return JSON.stringify(value)
}

/** The headers a recipe's requests carry: its own, then the key. */
export function recipeHeaders(recipe: Recipe, key: string): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const header of recipe.headers) headers[header.name] = header.value
  const auth = recipe.auth
  if (auth.type === 'bearer') Object.assign(headers, bearer(key))
  else if (auth.type === 'header') headers[auth.name] = key
  else Object.assign(headers, auth.user ? basic(auth.user, key) : basic(key, ''))
  return headers
}

/** Runs a recipe: its requests together, each answer's fields into its sections. */
export async function checkRecipe(recipe: Recipe, { key, ask, card }: CheckInput): Promise<void> {
  const headers = recipeHeaders(recipe, key)
  const answers = await Promise.all(recipe.requests.map((request) => ask(request.url, { headers })))
  if (answers.every((answer) => !answer.ok && answer.reason === 'refused')) {
    // Every request refused it: the key, not a permission.
    take(card, 'account', answers[0]!, () => {}, { refusesKey: true })
  }
  answers.forEach((answer, index) => {
    const request = recipe.requests[index]!
    const sections = [...new Set(request.fields.map((field) => field.section))]
    take(card, sections, answer, (json) => {
      for (const field of request.fields)
        card.add(field.section, field.label, shown(readPath(json, field.path)))
    })
  })
}

/** The sections a recipe fills, for the card's "not available" notes. */
export function recipeSections(recipe: Recipe): Section[] {
  return [
    ...new Set(recipe.requests.flatMap((request) => request.fields.map((field) => field.section))),
  ]
}

function text(value: unknown, what: string, max: number): string {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  if (trimmed === '') throw new RecipeError(`${what} is missing.`)
  if (trimmed.length > max) throw new RecipeError(`${what} is longer than ${max} characters.`)
  // eslint-disable-next-line no-control-regex -- matching control characters is the point: they're refused
  if (/[\u0000-\u001f\u007f]/.test(trimmed))
    throw new RecipeError(`${what} has characters that can’t be used.`)
  return trimmed
}

function arrayOf(value: unknown, what: string): unknown[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new RecipeError(`The recipe’s ${what} must be a list.`)
  return value
}
