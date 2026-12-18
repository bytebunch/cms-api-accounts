# API Accounts

A plugin for [OTW CMS](https://github.com/OTWSRL/otw-cms). Pick a service, give it one API key or
access token, and see that account as far as the service's API shows it: who owns it, its plan,
its usage this month, its limits and its balance.

It's under **Tools › API Accounts**, for administrators. To find a service, type any part of its
name in the **Service** box; every word typed counts, and the arrow keys and Enter choose. Without
scripts, it's a plain list.

## What each service shows

What a service can show depends on its API and on what the key is allowed to read. A section the
service's API doesn't offer says so. A call the key isn't allowed to make says "Not allowed for
this key", and the rest of the card still shows.

| Service            | Key                                 | What the card shows                                                                                                                                                                                                                                                    |
| ------------------ | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude (Anthropic) | API key, or Admin API key           | The organization. With an Admin key, also the member count and the admins, this month's tokens and cost by model, and the rate limits. Anthropic has no balance API.                                                                                                   |
| OpenAI             | API key or Admin API key            | Any key: whose it is (a person's name and email, or a service account's name), its organization, its role there and its project. An Admin key also: the member count and owners, this month's cost and tokens by model, and the rate limits of the first two projects. |
| OpenRouter         | API key                             | The key's own spend and limit. With a management key, the account's credits.                                                                                                                                                                                           |
| ElevenLabs         | API key                             | Email, tier, characters used of the month's limit, voice slots.                                                                                                                                                                                                        |
| DeepSeek           | API key                             | The balance, in each currency.                                                                                                                                                                                                                                         |
| Replicate          | API token                           | The account's name. Replicate has no billing API.                                                                                                                                                                                                                      |
| Vercel AI Gateway  | AI Gateway key                      | Credits left and used, and the token pass.                                                                                                                                                                                                                             |
| Vercel             | Access token                        | User, teams and their plans, this month's charges by product, limits.                                                                                                                                                                                                  |
| Cloudflare         | User or account API token           | The user, its accounts, the token's state, the plan, the billing balance, the API rate limit. An account token (`cfat_…`) needs its account ID.                                                                                                                        |
| DigitalOcean       | Personal access token               | Email, team, status, Droplet and IP limits, usage this month, balance.                                                                                                                                                                                                 |
| Netlify            | Personal access token               | The user, each team's plan, sites and members used of those included. Netlify has no usage API.                                                                                                                                                                        |
| GitHub             | Personal access token               | Login, primary email, plan, API rate limits, this month's billed usage.                                                                                                                                                                                                |
| Twilio             | Auth Token, with the Account SID    | The account, this month's spend by kind, the balance.                                                                                                                                                                                                                  |
| SendGrid           | API key                             | Whatever the key's scopes allow: email, profile, free or paid, sending this month, email credits.                                                                                                                                                                      |
| Resend             | Full-access API key                 | Emails today and this month against their caps, other caps. Resend has no account API.                                                                                                                                                                                 |
| Mailgun            | API key, with the region (US or EU) | The key's user, and emails this month against the monthly limit.                                                                                                                                                                                                       |
| Brevo              | API key                             | Email, company, plans and their credits.                                                                                                                                                                                                                               |

Usage periods are this month so far, in UTC, wherever the service takes a period.

Members and email addresses: Claude and OpenAI show the number of members, and the names and
emails of admins (Claude) or owners (OpenAI) only. An OpenAI key that isn't an Admin key shows its
own owner's name and email, or its service account's name, and nobody else's. GitHub shows the
primary address only.

## Custom services

For a service that isn't listed, add a **custom service** (Tools › API Accounts, then "Add a custom
service"): up to five https addresses asked with GET, the key sent the same way to each, and the
fields to show from each answer.

- **How the key is sent:** as a bearer token (`Authorization: Bearer …`), in a header you name (such
  as `x-api-key`), or as HTTP Basic sign-in with a user name (left empty, the key is the user name
  with an empty password, as Stripe takes it). Never in the address.
- **Other headers:** up to five, one per line, `Name: value`, such as `anthropic-version:
2026-10-21`. They're saved as written, so they must not hold secrets.
- **Fields:** one per line, `section | label | path`. The section is `account`, `plan`, `usage`,
  `limits` or `balance`. The path is like `data.balance` or `items[0].used`. Only the fields named
  are shown and kept.

There can be 20 custom services. Changing or deleting one drops the kept key if it was checked
against that service, so a changed address can't receive it.

## Setting it up

1. Install it from **Plugins › Add New** (search for "API Accounts"), or add
   `@bytebunch/plugin-api-accounts` to the site's dependencies and to `cms.config.json`'s plugins.
2. To keep the last key, so **Refresh** works without typing it again, set this on the server and
   restart:

   ```sh
   API_ACCOUNTS_ENCRYPTION_KEYS="v1:$(openssl rand -base64 32)"
   ```

   Without it, everything works, but each check's key is forgotten once the check is done.

   To change the encryption key, put the new one first and keep the old one until a check has
   saved the key again: `API_ACCOUNTS_ENCRYPTION_KEYS="v2:<new>,v1:<old>"`.

## What it keeps, and how

- **One key at most:** the last one checked, whatever the service. Each check replaces the one
  before. It is sealed with AES-256-GCM under `API_ACCOUNTS_ENCRYPTION_KEYS`, and bound to the
  service it was checked against. A key the service refused isn't kept.
- **The last result:** only the fields the card shows, never the service's whole answer. Twilio's
  Auth Token, Brevo's SMTP login and automation key, and Cloudflare's card details are in the
  services' answers but are never read into the card.
- **The key never comes back to the page,** nor into a log or an error message. Only its last four
  characters are shown.
- **Forget** deletes the key and the result. Uninstalling the plugin (Plugins › Delete) drops its
  tables.

Every call goes through the CMS's guarded fetch: no private or local addresses, no redirects, at
most 1 MB of an answer, 10 seconds a call and 30 seconds a check. Each administrator can check 20
times an hour. None of the calls costs anything at the services; they count against the services'
own rate limits.

## Requirements

OTW CMS 1.26 or later, Node 22.18 or later.

## Developing

The repo is the plugin; `site/` is an OTW CMS site it's tested on. Both link the CMS's packages
from a checkout of [otw-cms](https://github.com/OTWSRL/otw-cms) beside this one, in `../nextjs-cms`.

```sh
git clone https://github.com/OTWSRL/otw-cms nextjs-cms
git clone https://github.com/bytebunch/cms-api-accounts
(cd nextjs-cms && pnpm install)
cd cms-api-accounts && pnpm install
pnpm test:all   # lint, formatting, types, unit and integration tests, then the browser tests
```

The browser tests start the site on port 3520 and a stand-in service, over https, on port 3521.
They need `openssl` to make the stand-in's certificate.

Releases use [Changesets](https://github.com/changesets/changesets): `pnpm changeset`, then
`pnpm version-packages`, commit and push; the release workflow publishes once CI passes.

## Licence

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
