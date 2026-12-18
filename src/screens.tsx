import {
  ButtonLink,
  FormButton,
  FormField,
  FormTable,
  Notice,
  Postbox,
  SubmitButton,
} from '@otwdesign/admin-ui'
import type { KeyringState, ServiceChoice } from './admin'
import { SECTIONS, SECTION_TITLES, type Card } from './card'
import { ENV } from './keyring'
import { REQUEST_SLOTS, type RecipeFormValues } from './recipe-form'
import { RECIPE_LIMITS } from './recipes'
import type { ServiceGroup } from './service-filter'
import { ServiceSelect } from './service-select'
import type { LastCheck } from './store'

const CHECK_FORM = 'api-accounts-check'
const RECIPE_FORM = 'api-accounts-recipe'
const SEARCH = 'api-accounts-search'

/** The admin's own select arrow, so the search box reads as the list it stands in for. */
const ARROW =
  "url('data:image/svg+xml;charset=US-ASCII,%3Csvg%20width%3D%2220%22%20height%3D%2220%22%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3Cpath%20d%3D%22M5%206l5%205%205-5%202%201-7%207-7-7%202-1z%22%20fill%3D%22%23555%22%2F%3E%3C%2Fsvg%3E')"

/** The service search box, drawn as the admin draws a select and its open list. */
const SEARCH_STYLES = `
.${SEARCH} { position: relative; display: inline-block; width: 25em; max-width: 100%; vertical-align: middle; }
.${SEARCH} input { width: 100%; margin: 0; padding-right: 32px; background: #fff ${ARROW} no-repeat right 8px top 55%; background-size: 16px 16px; }
.${SEARCH}-list { position: absolute; z-index: 100; top: calc(100% + 4px); left: 0; right: 0; max-height: min(22em, 60vh); overflow-y: auto; overscroll-behavior: contain; padding: 4px 0; border: 1px solid var(--wp-input-border, #8c8f94); border-radius: 2px; background: #fff; box-shadow: 0 4px 12px rgb(0 0 0 / 0.12); }
.${SEARCH}-list[hidden] { display: none; }
.${SEARCH}-group { padding: 8px 12px 4px; color: #646970; font-size: 12px; font-weight: 600; }
.${SEARCH} [role='option'] { padding: 6px 12px 6px 20px; cursor: pointer; }
.${SEARCH} [role='option'][aria-selected='true'] { font-weight: 600; }
.${SEARCH} [role='option'].is-active { background: var(--wp-highlight, #2271b1); color: #fff; }
.${SEARCH}-none { margin: 0; padding: 8px 12px; color: #646970; }
@media screen and (max-width: 782px) { .${SEARCH} { width: 100%; } }
`

/** A value as a CSS string, as the CMS's own show-when rules write it: nothing in it can end the rule. */
const quote = (value: string) =>
  `"${value.replace(/["\\]/g, '\\$&').replace(/[<>\n\r\f]/g, (char) => `\\${char.codePointAt(0)!.toString(16)} `)}"`

/**
 * Hides `[data-show=target]` in `form` unless the control named `control` has one of `values`
 * chosen: a style rule, so the form follows the choice with no script at all.
 */
function showWhen(form: string, control: string, rows: Record<string, readonly string[]>): string {
  return Object.entries(rows)
    .map(([target, values]) => {
      const chosen = values.map((value) => `[value=${quote(value)}]`).join(', ')
      return `#${form}:not(:has([name=${quote(control)}] option:is(${chosen}):checked)) [data-show=${quote(target)}] { display: none; }`
    })
    .join('\n')
}

// ── Tools › API Accounts ──────────────────────────────────────────────────────

export function AccountsPage({
  services,
  recipes,
  last,
  keyring,
  checkUrl,
  refreshUrl,
  forgetUrl,
  customUrl,
}: {
  services: ServiceChoice[]
  recipes: { id: string; name: string }[]
  last: LastCheck | null
  keyring: KeyringState
  checkUrl: string
  refreshUrl: string
  forgetUrl: string
  customUrl: string
}) {
  const fields = new Map<string, { field: ServiceChoice['fields'][number]; services: string[] }>()
  for (const service of services) {
    for (const field of service.fields) {
      const entry = fields.get(field.name) ?? { field, services: [] }
      entry.services.push(service.id)
      fields.set(field.name, entry)
    }
  }
  const rules = showWhen(CHECK_FORM, 'service', {
    ...Object.fromEntries([...fields].map(([name, entry]) => [name, entry.services])),
    ...Object.fromEntries(services.map((service) => [`help-${service.id}`, [service.id]])),
  })
  const groups: ServiceGroup[] = [
    ...[...new Set(services.map((service) => service.group))].map((group) => ({
      label: group,
      options: services
        .filter((service) => service.group === group)
        .map((service) => ({ value: service.id, label: service.label })),
    })),
    ...(recipes.length > 0
      ? [
          {
            label: 'Custom services',
            options: recipes.map((recipe) => ({ value: recipe.id, label: recipe.name })),
          },
        ]
      : []),
  ]
  const chosen = last?.service ?? services[0]?.id ?? ''

  return (
    <div className="api-accounts">
      <KeyringNotice keyring={keyring} />
      {last && <LastResult last={last} refreshUrl={refreshUrl} forgetUrl={forgetUrl} />}

      <Postbox id="api-accounts-check-box" title="Check a key">
        <style href={CHECK_FORM} precedence="default">
          {rules}
        </style>
        <style href={SEARCH} precedence="default">
          {SEARCH_STYLES}
        </style>
        <form id={CHECK_FORM} method="post" action={checkUrl} autoComplete="off">
          <FormTable>
            <FormField label="Service" htmlFor="api-accounts-service">
              <ServiceSelect
                id="api-accounts-service"
                name="service"
                groups={groups}
                defaultValue={chosen}
              />
              {services.map((service) => (
                <p key={service.id} className="description" data-show={`help-${service.id}`}>
                  <strong>{service.keyLabel}.</strong> {service.keyHelp}
                </p>
              ))}
            </FormField>
            <FormField
              label="API key or token"
              htmlFor="api-accounts-key"
              description="Sent only to the service chosen. Only its last four characters are shown afterwards."
            >
              <input
                id="api-accounts-key"
                name="key"
                type="password"
                className="regular-text"
                autoComplete="off"
                spellCheck={false}
                required
              />
            </FormField>
            {[...fields.values()].map(({ field }) => (
              <FormField
                key={field.name}
                label={field.label}
                htmlFor={`api-accounts-${field.name}`}
                description={field.help}
                row={{ 'data-show': field.name }}
              >
                {field.options ? (
                  <select id={`api-accounts-${field.name}`} name={field.name}>
                    {field.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={`api-accounts-${field.name}`}
                    name={field.name}
                    type="text"
                    className="regular-text code"
                    spellCheck={false}
                    defaultValue={last?.values[field.name] ?? ''}
                  />
                )}
              </FormField>
            ))}
          </FormTable>
          <SubmitButton>Check</SubmitButton>
        </form>
        <p>
          A service that isn’t listed? <a href={customUrl}>Add a custom service</a> that asks it for
          the fields you name.
        </p>
      </Postbox>
    </div>
  )
}

function KeyringNotice({ keyring }: { keyring: KeyringState }) {
  if (keyring.kind === 'ready') return null
  return (
    <Notice type="warning" inline>
      <p>
        {keyring.kind === 'invalid' ? (
          <>
            <code>{ENV}</code> is set wrong: {keyring.problem} Until it is fixed, a check’s result
            is kept but its key isn’t.
          </>
        ) : (
          <>
            Keys aren’t kept between checks: a check’s result is kept, its key isn’t, so Refresh
            asks for the key again. To keep the last key, encrypted, set <code>{ENV}</code> on the
            server to <code>v1:</code> followed by 32 random bytes in base64 (
            <code>openssl rand -base64 32</code>), and restart it.
          </>
        )}
      </p>
    </Notice>
  )
}

function LastResult({
  last,
  refreshUrl,
  forgetUrl,
}: {
  last: LastCheck
  refreshUrl: string
  forgetUrl: string
}) {
  const when = `${last.checkedAt.slice(0, 16).replace('T', ' ')} UTC`
  return (
    <Postbox
      id="api-accounts-last"
      title={last.label}
      actions={
        <>
          {last.keySaved && (
            <FormButton action={refreshUrl} variant="primary" small>
              Refresh
            </FormButton>
          )}{' '}
          <FormButton action={forgetUrl} variant="delete" small>
            Forget
          </FormButton>
        </>
      }
    >
      <p className="description">
        Checked {when} with the key ending <code>{last.keyHint}</code>.
        {!last.keySaved && ' The key wasn’t kept: check again with it to refresh.'}
      </p>
      {last.error !== null && (
        <Notice type="error" inline>
          <p>{last.error}</p>
        </Notice>
      )}
      {last.card && <CardView card={last.card} />}
    </Postbox>
  )
}

/** The card: five sections, each its values or why it has none. */
export function CardView({ card }: { card: Card }) {
  return (
    <div className="api-accounts-card">
      {SECTIONS.map((section) => {
        const { items, note } = card.sections[section]
        return (
          <section key={section} aria-labelledby={`api-accounts-${section}`}>
            <h3 id={`api-accounts-${section}`}>{SECTION_TITLES[section]}</h3>
            {items.length > 0 && (
              <table className="widefat striped">
                <tbody>
                  {items.map((item, index) => (
                    <tr key={index}>
                      <th scope="row">{item.label}</th>
                      <td>{item.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {note && <p className="description">{note}</p>}
          </section>
        )
      })}
    </div>
  )
}

// ── Custom services ───────────────────────────────────────────────────────────

export interface RecipeSummary {
  id: string
  name: string
  requests: number
  hosts: string[]
}

export function CustomPage({
  recipes,
  editor,
  pageUrl,
  accountsUrl,
  saveUrl,
  deleteUrl,
}: {
  recipes: RecipeSummary[]
  editor: { id: string | null; values: RecipeFormValues } | null
  pageUrl: string
  accountsUrl: string
  saveUrl: string
  deleteUrl: string
}) {
  const full = recipes.length >= RECIPE_LIMITS.recipes
  return (
    <div className="api-accounts">
      <p>
        <a href={accountsUrl}>← API Accounts</a>
      </p>
      <p>
        A custom service asks up to {RECIPE_LIMITS.requests} addresses of a service with your key
        and shows the fields you name from each answer. It keeps no key: the key is given on API
        Accounts, like any other.
      </p>
      {recipes.length === 0 ? (
        <p>No custom services yet.</p>
      ) : (
        <table className="widefat striped">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Asks</th>
              <th scope="col">Requests</th>
              <th scope="col">
                <span className="screen-reader-text">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {recipes.map((recipe) => (
              <tr key={recipe.id}>
                <td>
                  <a href={`${pageUrl}?edit=${encodeURIComponent(recipe.id)}`}>{recipe.name}</a>
                </td>
                <td>{recipe.hosts.join(', ')}</td>
                <td>{recipe.requests}</td>
                <td>
                  <FormButton action={deleteUrl} fields={{ id: recipe.id }} variant="delete" small>
                    Delete {recipe.name}
                  </FormButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!editor &&
        (full ? (
          <p>There can be {RECIPE_LIMITS.recipes} custom services at most.</p>
        ) : (
          <p>
            <ButtonLink href={`${pageUrl}?new=1`} variant="primary">
              Add a Custom Service
            </ButtonLink>
          </p>
        ))}
      {editor && <RecipeEditor editor={editor} saveUrl={saveUrl} pageUrl={pageUrl} />}
    </div>
  )
}

function RecipeEditor({
  editor: { id, values },
  saveUrl,
  pageUrl,
}: {
  editor: { id: string | null; values: RecipeFormValues }
  saveUrl: string
  pageUrl: string
}) {
  const rules = showWhen(RECIPE_FORM, 'authType', {
    'auth-header': ['header'],
    'auth-user': ['basic'],
  })
  return (
    <Postbox
      id="api-accounts-recipe-box"
      title={id ? `Edit ${values.name}` : 'Add a custom service'}
    >
      <style href={RECIPE_FORM} precedence="default">
        {rules}
      </style>
      <form id={RECIPE_FORM} method="post" action={saveUrl}>
        {id && <input type="hidden" name="id" value={id} />}
        <FormTable>
          <FormField label="Name" htmlFor="recipe-name">
            <input
              id="recipe-name"
              name="name"
              type="text"
              className="regular-text"
              maxLength={RECIPE_LIMITS.name}
              defaultValue={values.name}
              required
            />
          </FormField>
          <FormField label="The key is sent" htmlFor="recipe-auth">
            <select id="recipe-auth" name="authType" defaultValue={values.authType}>
              <option value="bearer">As a bearer token (Authorization: Bearer …)</option>
              <option value="header">In a header of its own</option>
              <option value="basic">As HTTP Basic sign-in</option>
            </select>
          </FormField>
          <FormField
            label="Header name"
            htmlFor="recipe-auth-header"
            description="Such as x-api-key."
            row={{ 'data-show': 'auth-header' }}
          >
            <input
              id="recipe-auth-header"
              name="authHeader"
              type="text"
              className="regular-text code"
              defaultValue={values.authHeader}
            />
          </FormField>
          <FormField
            label="User name"
            htmlFor="recipe-auth-user"
            description="The key is the password. Left empty, the key is the user name and the password is empty."
            row={{ 'data-show': 'auth-user' }}
          >
            <input
              id="recipe-auth-user"
              name="authUser"
              type="text"
              className="regular-text code"
              defaultValue={values.authUser}
            />
          </FormField>
          <FormField
            label="Other headers"
            htmlFor="recipe-headers"
            description={`Sent with every request, one per line: Name: value (such as anthropic-version: 2026-10-21). ${RECIPE_LIMITS.headers} at most; no secrets, they’re saved as written.`}
          >
            <textarea
              id="recipe-headers"
              name="headers"
              rows={3}
              className="large-text code"
              defaultValue={values.headers}
            />
          </FormField>
          {Array.from({ length: REQUEST_SLOTS }, (_, index) => (
            <FormField
              key={index}
              label={`Request ${index + 1}`}
              htmlFor={`recipe-url-${index}`}
              description={
                index === 0
                  ? 'An https address, asked with GET. Fields, one per line: section | label | path, where the section is account, plan, usage, limits or balance, and the path is like data.balance or items[0].used.'
                  : undefined
              }
            >
              <input
                id={`recipe-url-${index}`}
                name={`url${index}`}
                type="url"
                className="large-text code"
                placeholder="https://api.example.com/v1/account"
                aria-label={`Request ${index + 1} address`}
                defaultValue={values.requests[index]?.url ?? ''}
              />
              <textarea
                name={`fields${index}`}
                rows={3}
                className="large-text code"
                placeholder="balance | Credits left | data.credits"
                aria-label={`Request ${index + 1} fields`}
                defaultValue={values.requests[index]?.fields ?? ''}
              />
            </FormField>
          ))}
        </FormTable>
        <SubmitButton>{id ? 'Save Changes' : 'Add Custom Service'}</SubmitButton>
      </form>
      <p>
        <a href={pageUrl}>Cancel</a>
      </p>
    </Postbox>
  )
}
