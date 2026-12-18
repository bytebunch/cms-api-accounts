import type { Database } from '@otwdesign/sdk'
import { sql } from 'drizzle-orm'
import type { Card } from './card'
import type { Recipe } from './recipes'

/** The last check as the screen shows it: never the key, only its last characters. */
export interface LastCheck {
  service: string
  label: string
  values: Record<string, string>
  keyHint: string
  /** Whether Refresh can ask again: the key was sealed and kept. */
  keySaved: boolean
  card: Card | null
  error: string | null
  checkedAt: string
}

/** What a check saves. `sealedKey` null: the key isn't kept. */
export interface SavedCheck {
  service: string
  label: string
  values: Record<string, string>
  sealedKey: string | null
  keyHint: string
  card: Card | null
  error: string | null
  checkedBy: string
}

/** Checks one administrator may make in an hour. */
export const CHECKS_PER_HOUR = 20

type Rows<T> = { rows: T[] }
const rows = async <T>(query: Promise<unknown>) => ((await query) as Rows<T>).rows

interface LastRow {
  service: string
  label: string
  field_values: Record<string, string>
  sealed_key: string | null
  key_hint: string
  card: Card | null
  error: string | null
  checked_at: string | Date
}

export function createStore(db: () => Database) {
  return {
    async last(): Promise<LastCheck | null> {
      const [row] = await rows<LastRow>(
        db().execute(sql`SELECT * FROM api_accounts_last WHERE id = 1`),
      )
      if (!row) return null
      return {
        service: row.service,
        label: row.label,
        values: row.field_values,
        keyHint: row.key_hint,
        keySaved: row.sealed_key !== null,
        card: row.card,
        error: row.error,
        checkedAt: new Date(row.checked_at).toISOString(),
      }
    },

    /** The saved key, still sealed, with what it was checked against. */
    async sealed(): Promise<{
      service: string
      values: Record<string, string>
      sealedKey: string
      keyHint: string
    } | null> {
      const [row] = await rows<LastRow>(
        db().execute(
          sql`SELECT service, field_values, sealed_key, key_hint FROM api_accounts_last WHERE id = 1`,
        ),
      )
      return row?.sealed_key
        ? {
            service: row.service,
            values: row.field_values,
            sealedKey: row.sealed_key,
            keyHint: row.key_hint,
          }
        : null
    },

    /** Replaces the last check: there is only ever one, and one key. */
    async save(check: SavedCheck): Promise<void> {
      await db().execute(sql`
        INSERT INTO api_accounts_last
          (id, service, label, field_values, sealed_key, key_hint, card, error, checked_at, checked_by)
        VALUES (1, ${check.service}, ${check.label}, ${JSON.stringify(check.values)}::jsonb,
          ${check.sealedKey}, ${check.keyHint},
          ${check.card === null ? null : JSON.stringify(check.card)}::jsonb, ${check.error}, now(),
          ${check.checkedBy})
        ON CONFLICT (id) DO UPDATE SET
          service = excluded.service, label = excluded.label, field_values = excluded.field_values,
          sealed_key = excluded.sealed_key, key_hint = excluded.key_hint, card = excluded.card,
          error = excluded.error, checked_at = excluded.checked_at, checked_by = excluded.checked_by
      `)
    },

    /** Deletes the last check and its key. */
    async forget(): Promise<void> {
      await db().execute(sql`DELETE FROM api_accounts_last`)
    },

    /** Drops the saved key of a service, keeping the result: its recipe changed or went. */
    async forgetKeyOf(service: string): Promise<void> {
      await db().execute(
        sql`UPDATE api_accounts_last SET sealed_key = NULL WHERE service = ${service}`,
      )
    },

    /** Counts one more check for `userId`; false once over `CHECKS_PER_HOUR` this hour. */
    async countCheck(userId: string): Promise<boolean> {
      await db().execute(sql`DELETE FROM api_accounts_checks WHERE at < now() - interval '1 hour'`)
      await db().execute(sql`INSERT INTO api_accounts_checks (user_id) VALUES (${userId})`)
      const [row] = await rows<{ count: number | string }>(
        db().execute(
          sql`SELECT count(*) AS count FROM api_accounts_checks WHERE user_id = ${userId}`,
        ),
      )
      return Number(row?.count ?? 0) <= CHECKS_PER_HOUR
    },

    async recipes(): Promise<Recipe[]> {
      const found = await rows<{ definition: Recipe }>(
        db().execute(sql`SELECT definition FROM api_accounts_recipes ORDER BY lower(name), id`),
      )
      return found.map((row) => row.definition)
    },

    async recipe(id: string): Promise<Recipe | null> {
      const [row] = await rows<{ definition: Recipe }>(
        db().execute(sql`SELECT definition FROM api_accounts_recipes WHERE id = ${id}`),
      )
      return row?.definition ?? null
    },

    async recipeCount(): Promise<number> {
      const [row] = await rows<{ count: number | string }>(
        db().execute(sql`SELECT count(*) AS count FROM api_accounts_recipes`),
      )
      return Number(row?.count ?? 0)
    },

    async saveRecipe(recipe: Recipe): Promise<void> {
      await db().execute(sql`
        INSERT INTO api_accounts_recipes (id, name, definition, updated_at)
        VALUES (${recipe.id}, ${recipe.name}, ${JSON.stringify(recipe)}::jsonb, now())
        ON CONFLICT (id) DO UPDATE SET
          name = excluded.name, definition = excluded.definition, updated_at = now()
      `)
    },

    async deleteRecipe(id: string): Promise<void> {
      await db().execute(sql`DELETE FROM api_accounts_recipes WHERE id = ${id}`)
    },
  }
}

export type Store = ReturnType<typeof createStore>
