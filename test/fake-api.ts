import type { SafeFetch, SafeFetchInit } from '@otwdesign/sdk'
import { createMemoryLogger } from '@otwdesign/testing'
import { runCheck, targetFor, type Outcome } from '../src/check'
import type { Recipe } from '../src/recipes'

/** One request a check made: where, and with which headers (names in lower case). */
export interface Call {
  method: string
  url: URL
  headers: Record<string, string>
  maxBytes: number | undefined
}

/** How the stand-in answers one address: JSON (200), an answer of its own, or a function. */
export type Route = unknown | Reply | ((call: Call) => Reply | Promise<Reply>)

export class Reply {
  constructor(
    readonly status: number,
    readonly body: string,
    readonly headers: Record<string, string> = {},
  ) {}
}

export const reply = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Reply(status, typeof body === 'string' ? body : JSON.stringify(body), {
    'content-type': 'application/json',
    ...headers,
  })

/** An answer whose body fails as it's read, as safeFetch's does past `maxBytes`. */
export const tooLarge = () => new Reply(200, '\u0000too-large')

/** An answer that never comes: the call's own time limit ends it. */
export const never = () => new Promise<Reply>(() => {})

/**
 * A stand-in for every outside service: routes are `METHOD https://host/path`, matched without
 * the query; anything else answers 404. Records every call.
 */
export function fakeApi(routes: Record<string, Route>) {
  const calls: Call[] = []
  const fetch: SafeFetch = async (input, init: SafeFetchInit = {}) => {
    const url = new URL(String(input))
    const headers: Record<string, string> = {}
    new Headers(init.headers).forEach((value, name) => (headers[name] = value))
    const call: Call = { method: init.method ?? 'GET', url, headers, maxBytes: init.maxBytes }
    calls.push(call)
    const route = routes[`${call.method} ${url.origin}${url.pathname}`]
    let answer: Reply
    if (route === undefined) answer = reply(404, { error: 'not found' })
    else if (typeof route === 'function') {
      const pending = Promise.resolve(route(call) as Reply)
      const signal = init.signal
      answer = await (signal
        ? Promise.race([
            pending,
            new Promise<never>((_, fail) => {
              if (signal.aborted) fail(signal.reason)
              signal.addEventListener('abort', () => fail(signal.reason), { once: true })
            }),
          ])
        : pending)
    } else if (route instanceof Reply) answer = route
    else answer = reply(200, route)
    if (answer.body.startsWith('\u0000too-large')) {
      const failing = new ReadableStream({
        start(controller) {
          controller.error(new Error('The answer is larger than 1000000 bytes'))
        },
      })
      return new Response(failing, { status: answer.status, headers: answer.headers })
    }
    return new Response(answer.body, { status: answer.status, headers: answer.headers })
  }
  return { fetch, calls }
}

export const NOW = new Date('2026-12-18T10:20:00Z')

/** Checks a service (or a recipe) against the stand-in, as the admin's action does. */
export async function check(
  service: string,
  key: string,
  routes: Record<string, Route>,
  options: {
    values?: Record<string, string>
    recipe?: Recipe
    timeouts?: { callMs: number; checkMs: number }
  } = {},
): Promise<Outcome & { calls: Call[]; logger: ReturnType<typeof createMemoryLogger> }> {
  const api = fakeApi(routes)
  const logger = createMemoryLogger()
  const target = await targetFor(service, async (id) =>
    options.recipe?.id === id ? options.recipe : null,
  )
  const outcome = await runCheck(target, {
    key,
    values: options.values ?? {},
    fetch: api.fetch,
    logger,
    userAgent: 'API-Accounts/test',
    now: NOW,
    timeouts: options.timeouts,
  })
  return { ...outcome, calls: api.calls, logger }
}

/** A card's section as `label: value` lines, with its note last. */
export function lines(outcome: Outcome, section: string): string[] {
  if (!outcome.card) throw new Error(`No card: ${outcome.error}`)
  const it = outcome.card.sections[section as keyof typeof outcome.card.sections]
  return [
    ...it.items.map((item) => `${item.label}: ${item.value}`),
    ...(it.note ? [`(${it.note})`] : []),
  ]
}
