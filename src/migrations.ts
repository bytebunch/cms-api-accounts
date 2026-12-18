import type { Migration } from '@otwdesign/sdk'
import { sql } from 'drizzle-orm'

/** The plugin's tables, for its uninstall to drop. */
export const TABLES = ['api_accounts_last', 'api_accounts_recipes', 'api_accounts_checks'] as const

export const migrations: readonly Migration[] = [
  {
    id: '0001_tables',
    up: async (db) => {
      // The last check, whoever made it: one row at most. The key is sealed with the keyring from
      // the server's environment, or not kept at all.
      await db.execute(sql`
        CREATE TABLE api_accounts_last (
          id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
          service text NOT NULL,
          label text NOT NULL,
          field_values jsonb NOT NULL DEFAULT '{}',
          sealed_key text,
          key_hint text NOT NULL,
          card jsonb,
          error text,
          checked_at timestamptz NOT NULL DEFAULT now(),
          checked_by text NOT NULL
        )
      `)
      // Services of the owner's own: where to ask and what to show. No keys.
      await db.execute(sql`
        CREATE TABLE api_accounts_recipes (
          id text PRIMARY KEY,
          name text NOT NULL,
          definition jsonb NOT NULL,
          updated_at timestamptz NOT NULL DEFAULT now()
        )
      `)
      // When each administrator checked, for the hourly limit: rows older than an hour go.
      await db.execute(sql`
        CREATE TABLE api_accounts_checks (
          user_id text NOT NULL,
          at timestamptz NOT NULL DEFAULT now()
        )
      `)
      await db.execute(
        sql`CREATE INDEX api_accounts_checks_user ON api_accounts_checks (user_id, at)`,
      )
    },
  },
]
