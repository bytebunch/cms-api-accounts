# API Accounts: plan (2026-12-18)

> **As built (1.0.0), where it differs from the plan below:**
>
> - The capability is `api-accounts.manage`, named by the plugin's id as other plugins' are.
> - Without `API_ACCOUNTS_ENCRYPTION_KEYS`, a check's **result** is kept (so the page can show it)
>   but its key isn't; Refresh then asks for the key again.
> - A key the service refused isn't kept. Changing or deleting a custom service drops the kept key
>   if it was checked against it.
> - Custom Services is a page reached from API Accounts, not a second menu item.
> - A third table, `api_accounts_checks`, counts each administrator's checks for the hourly limit.
> - The custom-service editor is a plain form: other headers one per line (`Name: value`), and for
>   each request its fields one per line (`section | label | path`).

## Context

Pick a service, give it one API key or access token, and see that account as far as the service's API
shows it: owner and email, plan, usage this month, limits and balance. A ByteBunch plugin for OTW CMS:
Tools › API Accounts, `@bytebunch/plugin-api-accounts` on npm (org `bytebunch`, made 2026-12-18), public
repo `bytebunch/cms-api-accounts`, documented in its README. What each service returns, from its official
docs, is in `docs/research/` (ai.md, hosting.md, messaging.md).

## What it does

- **One screen, Tools › API Accounts**, for administrators (a capability `api_accounts.manage`, given to
  the Administrator role). A form: the service, its key, and the service's own extra fields (Twilio's
  Account SID, Mailgun's region, Cloudflare's account id for account tokens). **Check** asks the service
  and shows its card. Under it, the last check (service, when, the key's last four characters) with
  **Refresh** (asks again with the saved key) and **Forget** (deletes the key and the result).
- **One key kept, overall**: the last key used, whatever the service, encrypted with AES-256-GCM under a
  keyring from `API_ACCOUNTS_ENCRYPTION_KEYS` (`v1:<base64 of 32 bytes>`, newest first, so a new key can be
  rolled in). Without that variable the check still runs, nothing is saved, and the screen
  says how to set it (`openssl rand -base64 32`). The plugin never makes a key itself.
- **A card per service** in five sections: Account, Plan, Usage (this month so far, UTC, where the service
  takes a period), Limits, Balance. A section a service can't give says so ("not available from this
  service"); a call the key isn't allowed to make says "not allowed for this key" (403), never an error.
- **17 services**: AI: Claude (an ordinary key or an Admin key), OpenAI (Admin key), OpenRouter, ElevenLabs,
  DeepSeek, Replicate, Vercel AI Gateway. Hosting: Vercel, Cloudflare, DigitalOcean, Netlify, GitHub.
  Messaging: Twilio, SendGrid, Resend, Mailgun, Brevo. Claude's and OpenAI's members: the count and the
  owners/admins only.
- **Custom services** (a second screen, Tools › API Accounts › Custom Services): a name and up to five
  requests, each an https address, how the key is sent (Bearer, a header you name, or Basic with a
  user name), and up to 20 fields to show, each a label, a JSON path (`data.balance`,
  `items[0].used`) and which section it belongs to. At most 20 custom services.

## How it's built

Layout as `../otw-plugin-storage`: the repo root is the package, `site/` an OTW test site in the same pnpm
workspace, CMS packages linked from `../nextjs-cms` for development and `^1.26.0` as peers.

| File                   | What                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/index.tsx`        | `definePlugin`: id `api-accounts`, the capability, the uninstall (drops its tables). Nothing runs on site requests.                                                                                                                                                                                                                                                                 |
| `src/admin.tsx`        | `defineAdmin`: the two pages (`menu.parent: 'tools'`) and the actions (check, refresh, forget, save-recipe, delete-recipe), each behind the capability; screens imported on first use.                                                                                                                                                                                              |
| `src/screens.tsx`      | The form, the card, the custom-services list and editor, with `@otwdesign/admin-ui`.                                                                                                                                                                                                                                                                                                |
| `src/services/<id>.ts` | One module per service: its inputs and `check(ctx)`, which asks the service and returns the card. Imported only when chosen.                                                                                                                                                                                                                                                        |
| `src/check.ts`         | Runs a service: `cms.http.safeFetch` for every call (no private addresses, no redirects, answers capped), 10 s per call and 30 s overall, a service's calls in parallel; turns each answer into the card by naming the fields it keeps, so nothing else of an answer is stored (Twilio's `auth_token`, Brevo's SMTP login and automation key, Cloudflare's card details never are). |
| `src/keyring.ts`       | A versioned keyring (AES-256-GCM, newest key first), for `API_ACCOUNTS_ENCRYPTION_KEYS`; the key is sealed with the service's id as authenticated context.                                                                                                                                                                                                                          |
| `src/recipes.ts`       | A custom service's rules (https only, a header name's characters, the limits above) and the JSON path reader.                                                                                                                                                                                                                                                                       |
| `src/migrations.ts`    | Two tables: `api_accounts_last` (one row: service, extra fields, sealed key, key's last four, card, checked at) and `api_accounts_recipes`.                                                                                                                                                                                                                                         |

Rules the code keeps:

- The key never goes back to the page, into a log, an error message or the card: only its last four.
- Check and Refresh are limited to 20 an hour per administrator, so a slip can't hammer a service.
- What the card saves is only what it shows; Forget and the plugin's uninstall delete it.
- Amounts keep the service's own currency and unit (cents become dollars where the docs say cents).

## Tests

- **Each service** against recorded answers (from the docs' examples, as files in `test/fixtures/`): the
  fields it shows, a 403 on one call as "not allowed for this key", a 401 as "the key was refused", a
  timeout, a too-large answer, and that no secret of the answer reaches the saved card.
- **The keyring**: seal and open, a key from an older version, a damaged value, a missing variable.
- **Custom services**: the rules (http refused, a private address refused by safeFetch, a bad header
  name, the limits), the JSON paths (dots, indexes, a missing path).
- **The admin**: each action through `@otwdesign/testing`'s kernel, as an administrator and as an
  editor (refused), the key's last four only on the page.
- **Browser** (`site/e2e`, port 3520; a fake service on 3521 with `CMS_ALLOW_PRIVATE_ADDRESSES=1` in the
  test site only): check a custom service, see its card, Refresh, Forget.
- `pnpm test:all` (lint, format, types, unit, e2e) must pass before every push.

## Release

- `git init`, then the **public** repo `bytebunch/cms-api-accounts` (with `gh` as bytebunch).
- CI on GitHub (public repo, so on every push): checks out `OTWSRL/otw-cms` beside it, as the OTW
  plugins' CI does, and runs `pnpm test:all`.
- `release.yml` as the OTW plugins': Changesets, npm trusted publishing after CI passes. **The first
  publish of 1.0.0 is yours by hand** (`pnpm publish` with your security key), then you add the trusted
  publisher `bytebunch/cms-api-accounts` / `release.yml` on npmjs.com.
- Keywords include `otw-cms-plugin`, so the CMS's Add Plugins search finds it. Licence Apache-2.0, as
  the OTW plugins (say if you want another).

## Before it's done

- Performance: the bytes and the request time of a site page and an admin page with the plugin absent,
  installed and active (it should add nothing to the site, since nothing loads there).
- A packed install: `npm pack`, then into a new site made by `create-otw-cms` 1.26.0, built and started.
- A security review by the security-reviewer agent, when you ask for one, before 1.0.0 goes out.

## Not in version 1

Several keys at once, a history of checks, scheduled refreshes, alerts, a dashboard widget, other plugins
reading the results (all decided against on 2026-12-18), and services beyond the 17.
