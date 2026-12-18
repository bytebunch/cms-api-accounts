import type { SafeFetch } from '@otwdesign/sdk'
import { NOTES } from './card'

/** What a service answered, or why there is nothing to read. */
export type Answer =
  | { ok: true; status: number; json: unknown; headers: Headers }
  | {
      ok: false
      status: number | null
      /** `refused`: 401, the key itself was refused; `forbidden`: 403, not allowed for this key. */
      reason: 'refused' | 'forbidden' | 'not-found' | 'slow-down' | 'failed' | 'unreadable'
      /** In words, for the card: never the key, never the answer's body. */
      detail: string
    }

export interface AskInit {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
  /** `jsonl`: one JSON value per line (Vercel's billing charges), read as an array. */
  parse?: 'json' | 'jsonl'
}

export type Ask = (url: string, init?: AskInit) => Promise<Answer>

/** One call's time limit. */
export const CALL_TIMEOUT_MS = 10_000
/** The most of an answer that is read. */
export const ANSWER_MAX_BYTES = 1_000_000

/**
 * Asks with the CMS's guarded fetch: no private address, no redirect, an answer cut at
 * `ANSWER_MAX_BYTES`, each call given up after `CALL_TIMEOUT_MS` and all of them when `overall`
 * aborts. Every answer is read as JSON. Nothing here throws: a failure is an `Answer` too.
 */
export function asker(
  fetch: SafeFetch,
  {
    overall,
    userAgent,
    callTimeoutMs = CALL_TIMEOUT_MS,
  }: { overall?: AbortSignal; userAgent: string; callTimeoutMs?: number },
): Ask {
  return async (url, init = {}) => {
    const signals = [AbortSignal.timeout(callTimeoutMs), ...(overall ? [overall] : [])]
    let response: Response
    try {
      response = await fetch(url, {
        method: init.method ?? 'GET',
        headers: { accept: 'application/json', 'user-agent': userAgent, ...init.headers },
        ...(init.body !== undefined ? { body: init.body } : {}),
        signal: AbortSignal.any(signals),
        maxBytes: ANSWER_MAX_BYTES,
      })
    } catch (error) {
      return { ok: false, status: null, reason: 'failed', detail: whyFailed(error) }
    }
    const status = response.status
    if (status === 401) return failed(status, 'refused', 'The service refused this key.')
    if (status === 403) return failed(status, 'forbidden', NOTES.notAllowed)
    if (status === 404) return failed(status, 'not-found', 'Not found for this account.')
    if (status === 429) return failed(status, 'slow-down', NOTES.slowDown)
    let text: string
    try {
      text = await response.text()
    } catch (error) {
      return failed(status, 'unreadable', `The answer couldn’t be read: ${whyFailed(error)}`)
    }
    if (status < 200 || status >= 300) {
      return failed(status, 'failed', `The service answered ${status}.`)
    }
    try {
      const json =
        init.parse === 'jsonl'
          ? text
              .split('\n')
              .filter((line) => line.trim() !== '')
              .map((line) => JSON.parse(line) as unknown)
          : text === ''
            ? null
            : (JSON.parse(text) as unknown)
      return { ok: true, status, json, headers: response.headers }
    } catch {
      return failed(status, 'unreadable', 'The service’s answer wasn’t JSON.')
    }
  }
}

function failed(
  status: number,
  reason: Exclude<Answer, { ok: true }>['reason'],
  detail: string,
): Answer {
  return { ok: false, status, reason, detail }
}

function whyFailed(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  if (name === 'TimeoutError' || name === 'AbortError') return 'it didn’t answer in time'
  // safeFetch's own refusals (a private address, a redirect, too large an answer) say why.
  const message = error instanceof Error ? error.message : String(error)
  return message.slice(0, 200)
}

/** A value at a path of plain keys in a JSON answer, or `undefined`. */
export function at(json: unknown, ...path: (string | number)[]): unknown {
  let value: unknown = json
  for (const key of path) {
    if (value === null || typeof value !== 'object') return undefined
    value = (value as Record<string | number, unknown>)[key]
  }
  return value
}

/** The array at a path, or an empty one. */
export function list(json: unknown, ...path: (string | number)[]): unknown[] {
  const value = at(json, ...path)
  return Array.isArray(value) ? value : []
}
