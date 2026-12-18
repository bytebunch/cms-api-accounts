import { definePlugin, type AdminIcon } from '@otwdesign/sdk'
import { sql } from 'drizzle-orm'
import { migrations, TABLES } from './migrations'

declare module '@otwdesign/sdk' {
  interface Capabilities {
    /** Check API keys and see their accounts; add services of one's own. Administrators have it. */
    'api-accounts.manage': true
  }
}

export const MANAGE = 'api-accounts.manage'

// A key, in the admin menu's style: one colour, which the menu sets.
const KEY =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M6 6a4 4 0 0 1 3.87 3H18v2h-1.5v2.5h-2V11H13v2h-2v-2H9.87A4 4 0 1 1 6 6zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/></svg>'
const ICON: AdminIcon = `data:image/svg+xml;base64,${Buffer.from(KEY).toString('base64')}`

/**
 * The plugin: its capability and its tables. Nothing here runs on a site's pages: the admin
 * entry (`./admin`) holds the screens and the checks.
 */
export default definePlugin({
  id: 'api-accounts',
  version: '1.0.0',
  name: 'API Accounts',
  description:
    'Give one API key or access token and see that account’s owner, plan, usage this month, limits and balance, as far as the service’s API shows them.',
  icon: ICON,
  requires: { core: '^1.26.0' },
  migrations,

  uninstall: async ({ db }) => {
    for (const table of TABLES) await db.execute(sql.raw(`DROP TABLE IF EXISTS ${table}`))
  },

  setup(cms) {
    cms.auth.capability(MANAGE, { label: 'Check API keys and see their accounts' })
  },
})
