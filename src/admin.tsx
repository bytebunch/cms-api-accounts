import { ActionError, defineAdmin, type User } from '@otwdesign/sdk'
import plugin, { MANAGE } from './index'
import type { Target } from './check'
import type { Keyring } from './keyring'
import type { ServiceField } from './services/kit'

/** What the form shows of a service: no code, and its fields' patterns as text. */
export interface ServiceChoice {
  id: string
  label: string
  group: string
  keyLabel: string
  keyHelp: string
  fields: (Omit<ServiceField, 'pattern'> & { pattern: string })[]
}

/** Whether a key can be kept: the keyring is set and right, missing, or set wrong. */
export type KeyringState =
  { kind: 'ready' } | { kind: 'missing' } | { kind: 'invalid'; problem: string }

/**
 * The admin entry: Tools › API Accounts and its custom services. Next.js loads every route's code
 * when the server starts, the admin's included, so the screens, the services and the checks are
 * imported the first time they're used, and nothing of them costs the site's pages anything.
 */
export default defineAdmin(plugin, (cms) => {
  const screens = () => import('./screens')
  const modules = async () => {
    const [check, keyring, store, services, recipeForm] = await Promise.all([
      import('./check'),
      import('./keyring'),
      import('./store'),
      import('./services'),
      import('./recipe-form'),
    ])
    return { check, keyring, store: store.createStore(() => cms.db), services, recipeForm }
  }
  const userAgent = `API-Accounts/${cms.plugin.version} (OTW CMS plugin; +https://github.com/bytebunch/cms-api-accounts)`
  const home = cms.admin.url('/')
  const customPage = cms.admin.url('/custom')

  /** The keyring now, read from the environment each time: a missing one saves no key. */
  const keyringNow = async (): Promise<{ keyring: Keyring | null; state: KeyringState }> => {
    const { keyring } = await modules()
    try {
      const found = keyring.keyringFromEnv()
      return { keyring: found, state: found ? { kind: 'ready' } : { kind: 'missing' } }
    } catch (error) {
      const problem = error instanceof keyring.KeyringError ? error.message : 'It couldn’t be read.'
      cms.logger.warn('API Accounts: the encryption keys are set wrong', { problem })
      return { keyring: null, state: { kind: 'invalid', problem } }
    }
  }

  /** Words of an input or recipe error for the person; anything else is logged and said plainly. */
  const refusal = async (error: unknown): Promise<never> => {
    const { check } = await modules()
    const { RecipeError } = await import('./recipes')
    if (error instanceof check.InputError || error instanceof RecipeError)
      throw new ActionError(error.message)
    throw error
  }

  /** Runs a check, keeps its result and (with a keyring) its key, and says how it went. */
  const runAndSave = async (
    target: Target,
    key: string,
    values: Record<string, string>,
    user: User,
  ) => {
    const { check, keyring: ring, store } = await modules()
    if (!(await store.countCheck(user.id))) {
      throw new ActionError('That’s 20 checks this hour: try again later.')
    }
    const outcome = await check.runCheck(target, {
      key,
      values,
      fetch: cms.http.safeFetch,
      logger: cms.logger,
      userAgent,
    })
    const { keyring, state } = await keyringNow()
    // A refused key isn't kept: the last key is then none.
    const sealedKey = keyring && !outcome.refused ? ring.seal(keyring, key, target.id) : null
    const { keyHint } = await import('./format')
    await store.save({
      service: target.id,
      label: target.label,
      values,
      sealedKey,
      keyHint: keyHint(key),
      card: outcome.card,
      error: outcome.error,
      checkedBy: user.id,
    })
    if (outcome.error !== null) throw new ActionError(outcome.error)
    const notKept =
      state.kind === 'ready'
        ? ''
        : ' The key wasn’t kept, so Refresh will ask for it again: see the note on this page.'
    return { redirect: home, notice: `${target.label} checked.${notKept}` }
  }

  cms.admin.page({
    name: 'accounts',
    path: '/',
    title: 'API Accounts',
    capability: MANAGE,
    menu: { label: 'API Accounts', parent: 'tools', order: 70 },
    load: async () => {
      const [{ AccountsPage }, { store, services, check }, { state }] = await Promise.all([
        screens(),
        modules(),
        keyringNow(),
      ])
      const [last, recipes] = await Promise.all([store.last(), store.recipes()])
      return {
        Screen: AccountsPage,
        services: services.SERVICES.map((service): ServiceChoice => ({
          id: service.id,
          label: service.label,
          group: service.group,
          keyLabel: service.keyLabel,
          keyHelp: service.keyHelp,
          fields: service.fields.map((field) => ({ ...field, pattern: field.pattern.source })),
        })),
        recipes: recipes.map((recipe) => ({ id: check.customId(recipe.id), name: recipe.name })),
        last,
        keyring: state,
      }
    },
    component: ({ data: { Screen, ...shown } }) => (
      <Screen
        {...shown}
        checkUrl={cms.admin.actionUrl('check')}
        refreshUrl={cms.admin.actionUrl('refresh')}
        forgetUrl={cms.admin.actionUrl('forget')}
        customUrl={customPage}
      />
    ),
  })

  cms.admin.action({
    name: 'check',
    capability: MANAGE,
    handler: async ({ user, form }) => {
      const { check, store } = await modules()
      let target: Target, key: string, values: Record<string, string>
      try {
        target = await check.targetFor(String(form.get('service') ?? ''), (id) => store.recipe(id))
        key = check.cleanKey(form.get('key'))
        values = check.cleanValues(target, (name) => form.get(name))
      } catch (error) {
        return refusal(error)
      }
      return runAndSave(target, key, values, user)
    },
  })

  cms.admin.action({
    name: 'refresh',
    capability: MANAGE,
    handler: async ({ user }) => {
      const { check, keyring: ring, store } = await modules()
      const saved = await store.sealed()
      if (!saved) throw new ActionError('No key is kept: check again with the key.')
      const { keyring } = await keyringNow()
      if (!keyring)
        throw new ActionError('The key can’t be opened: API_ACCOUNTS_ENCRYPTION_KEYS isn’t set.')
      let key: string
      try {
        key = ring.open(keyring, saved.sealedKey, saved.service).plaintext
      } catch (error) {
        cms.logger.warn('API Accounts: the kept key couldn’t be opened', {
          problem: error instanceof Error ? error.message : 'unknown',
        })
        throw new ActionError(
          'The kept key can’t be opened with the encryption keys set now: check again with the key.',
        )
      }
      let target: Target
      try {
        target = await check.targetFor(saved.service, (id) => store.recipe(id))
      } catch (error) {
        return refusal(error)
      }
      return runAndSave(target, key, saved.values, user)
    },
  })

  cms.admin.action({
    name: 'forget',
    capability: MANAGE,
    handler: async () => {
      await (await modules()).store.forget()
      return { redirect: home, notice: 'The key and the last result were deleted.' }
    },
  })

  // ── Custom services ─────────────────────────────────────────────────────────

  cms.admin.page({
    name: 'custom',
    path: '/custom',
    title: 'Custom Services',
    capability: MANAGE,
    load: async ({ searchParams }) => {
      const [{ CustomPage }, { store, recipeForm }] = await Promise.all([screens(), modules()])
      const recipes = await store.recipes()
      const edit = typeof searchParams.edit === 'string' ? searchParams.edit : null
      const editing = edit ? (recipes.find((recipe) => recipe.id === edit) ?? null) : null
      const adding = searchParams.new === '1'
      return {
        Screen: CustomPage,
        recipes: recipes.map((recipe) => ({
          id: recipe.id,
          name: recipe.name,
          requests: recipe.requests.length,
          hosts: [...new Set(recipe.requests.map((request) => new URL(request.url).host))],
        })),
        editor:
          editing || adding
            ? {
                id: editing?.id ?? null,
                values: editing
                  ? recipeForm.recipeFormValues(editing)
                  : recipeForm.emptyRecipeForm(),
              }
            : null,
      }
    },
    component: ({ data: { Screen, ...shown } }) => (
      <Screen
        {...shown}
        pageUrl={customPage}
        accountsUrl={home}
        saveUrl={cms.admin.actionUrl('save-recipe')}
        deleteUrl={cms.admin.actionUrl('delete-recipe')}
      />
    ),
  })

  cms.admin.action({
    name: 'save-recipe',
    capability: MANAGE,
    handler: async ({ form }) => {
      const { check, store, recipeForm } = await modules()
      const { RECIPE_LIMITS } = await import('./recipes')
      const given = String(form.get('id') ?? '')
      const existing = given ? await store.recipe(given) : null
      if (given && !existing) throw new ActionError('That custom service no longer exists.')
      if (!existing && (await store.recipeCount()) >= RECIPE_LIMITS.recipes) {
        throw new ActionError(`There can be ${RECIPE_LIMITS.recipes} custom services at most.`)
      }
      const id = existing?.id ?? crypto.randomUUID()
      let recipe
      try {
        recipe = recipeForm.recipeFromForm(form, id)
      } catch (error) {
        return refusal(error)
      }
      await store.saveRecipe(recipe)
      // A kept key goes only where it was checked: a changed recipe could send it elsewhere.
      if (existing) await store.forgetKeyOf(check.customId(id))
      return { redirect: customPage, notice: `${recipe.name} saved.` }
    },
  })

  cms.admin.action({
    name: 'delete-recipe',
    capability: MANAGE,
    handler: async ({ form }) => {
      const { check, store } = await modules()
      const id = String(form.get('id') ?? '')
      const existing = id ? await store.recipe(id) : null
      if (!existing) throw new ActionError('That custom service no longer exists.')
      await store.deleteRecipe(id)
      await store.forgetKeyOf(check.customId(id))
      return { redirect: customPage, notice: `${existing.name} deleted.` }
    },
  })
})
