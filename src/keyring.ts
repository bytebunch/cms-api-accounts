import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

/**
 * The keys that encrypt the saved API key at rest, from `API_ACCOUNTS_ENCRYPTION_KEYS`:
 * `v2:<base64>,v1:<base64>`, each 32 random bytes (`openssl rand -base64 32`). The first encrypts;
 * every one decrypts, so a new key goes first and the old one stays until nothing uses it.
 */
export interface Keyring {
  current: string
  keys: ReadonlyMap<string, Buffer>
}

/** The server's environment variable that holds the keyring. */
export const ENV = 'API_ACCOUNTS_ENCRYPTION_KEYS'

const VERSION = /^[a-z0-9]{1,16}$/
const IV_BYTES = 12

export class KeyringError extends Error {
  override name = 'KeyringError'
}

/** Parses the setting, or throws a `KeyringError` naming what's wrong (never the key itself). */
export function parseKeyring(text: string): Keyring {
  const entries = text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  if (entries.length === 0) throw new KeyringError(`${ENV} is empty`)
  const keys = new Map<string, Buffer>()
  for (const [index, entry] of entries.entries()) {
    const colon = entry.indexOf(':')
    const version = entry.slice(0, colon)
    if (colon < 1 || !VERSION.test(version)) {
      throw new KeyringError(`${ENV} entry ${index + 1} needs a version: v1:<base64 of 32 bytes>`)
    }
    if (keys.has(version)) {
      throw new KeyringError(`${ENV} has version ${version} twice`)
    }
    const key = Buffer.from(entry.slice(colon + 1), 'base64')
    if (key.length !== 32) {
      throw new KeyringError(
        `${ENV} ${version} is ${key.length} bytes; it must be 32 (openssl rand -base64 32)`,
      )
    }
    keys.set(version, key)
  }
  return { current: entries[0]!.slice(0, entries[0]!.indexOf(':')), keys }
}

/**
 * Encrypts with AES-256-GCM under the current key. `context` (the service's id) is authenticated
 * with it, so a saved key can't be moved to another service's check.
 */
export function seal(keyring: Keyring, plaintext: string, context: string): string {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', keyring.keys.get(keyring.current)!, iv)
  cipher.setAAD(Buffer.from(context))
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return [keyring.current, iv, cipher.getAuthTag(), body]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64')))
    .join(':')
}

/**
 * Decrypts what `seal` wrote, with the key version it names. Throws a `KeyringError` when that
 * key is gone or the text was changed; `version` says whether it's due for re-encryption.
 */
export function open(
  keyring: Keyring,
  sealed: string,
  context: string,
): { plaintext: string; version: string } {
  const [version = '', iv, tag, body] = sealed.split(':')
  const key = keyring.keys.get(version)
  if (!key || iv === undefined || tag === undefined || body === undefined) {
    throw new KeyringError(key ? 'The saved key is damaged' : `${ENV} has no key ${version}`)
  }
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'))
    decipher.setAAD(Buffer.from(context))
    decipher.setAuthTag(Buffer.from(tag, 'base64'))
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(body, 'base64')),
      decipher.final(),
    ]).toString('utf8')
    return { plaintext, version }
  } catch {
    throw new KeyringError('The saved key is damaged or belongs to another service')
  }
}

/**
 * The keyring from the environment: `null` when the variable isn't set (nothing is saved then),
 * a `KeyringError` when it is set wrong.
 */
export function keyringFromEnv(env: NodeJS.ProcessEnv = process.env): Keyring | null {
  const text = env[ENV]
  return text === undefined || text.trim() === '' ? null : parseKeyring(text)
}
