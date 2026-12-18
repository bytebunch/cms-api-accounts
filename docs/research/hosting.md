# Hosting and cloud: what one token can read (official docs, 2026-12-18; no API was called)

Balance: DigitalOcean and Cloudflare (`billing/profile`); Vercel only for its AI Gateway with its own key. Netlify documents no usage or credits API. GitHub has metered usage, no balance.

## Vercel — `https://api.vercel.com`, `Authorization: Bearer <token>`

| Need       | Endpoint → fields                                                                                                                                                    | Notes                                                                                                                                                                                            |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Account    | `GET /v2/user` → `user.id, username, name, email, defaultTeamId, createdAt`                                                                                          | a token without rights gets these plus `limited:true`                                                                                                                                            |
| Plan       | `GET /v2/teams` → `teams[].id, slug, name, billing.plan, membership.role`                                                                                            | paginated (`limit`, `since`, `until`, `pagination.next`); app tokens need `read:team`; plan values beyond `enterprise` UNCONFIRMED                                                               |
| Limits     | `user.resourceConfig` (concurrent builds, function memory/duration…), `user.softBlock`                                                                               | `user.billing` shape undocumented (UNCONFIRMED)                                                                                                                                                  |
| Usage      | `GET /v1/billing/charges?teamId=&from=&to=` → FOCUS 1.3 JSONL: `BilledCost, BillingCurrency` (USD), `ServiceName, ConsumedQuantity, ConsumedUnit, ChargePeriodStart` | streamed, one line per day per product; days from midnight Los Angeles; ≤1 year; roles Owner/Member/Developer/Security/Billing/Enterprise Viewer; 503 + `Retry-After` = billing data unavailable |
| Balance    | AI Gateway: `GET https://ai-gateway.vercel.sh/v1/credits` → `balance, total_used` (USD), `token_pass{granted,remaining,resets_at}`                                   | documented for an AI Gateway key or OIDC token only; a normal token: UNCONFIRMED                                                                                                                 |
| Rate limit | `X-RateLimit-Limit/-Remaining/-Reset` (unix s), `Retry-After`                                                                                                        | per endpoint                                                                                                                                                                                     |

## Cloudflare — `https://api.cloudflare.com/client/v4`, `Authorization: Bearer <token>`

| Need        | Endpoint → fields                                                                                                                                  | Token / notes                                                  |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Token valid | user token `GET /user/tokens/verify` → `result.id, status, expires_on, not_before`; account token (`cfat_…`) `GET /accounts/{id}/tokens/verify`    | account tokens need the account id first                       |
| Email, name | `GET /user` → `id, email, first_name, last_name, suspended, two_factor_authentication_enabled, organizations[]`                                    | User Details Read; account tokens probably can't (UNCONFIRMED) |
| Accounts    | `GET /accounts` → `id, name, type, created_on`                                                                                                     | `page`, `per_page` 5–50; permission UNCONFIRMED                |
| Plan        | `GET /accounts/{id}/subscriptions` or `/user/subscriptions` → `rate_plan.public_name, price, currency, frequency, current_period_start/end, state` | Billing Read; USD                                              |
| Balance     | `GET /accounts/{id}/billing/profile` → `balance, next_bill_date, primary_email, payment_email, account_type`, masked card fields                   | Billing Read; currency UNCONFIRMED; drop the card fields       |
| Rate limit  | 1200 per 5 min per token; `Ratelimit` (`r=`, `t=`), `Ratelimit-Policy`, `retry-after`                                                              |                                                                |

## DigitalOcean — `https://api.digitalocean.com`, `Authorization: Bearer <token>`

| Need       | Endpoint → fields                                                                                            | Scope                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Account    | `GET /v2/account` → `account.uuid, email, email_verified, name, status, status_message, team{uuid,name}`     | `account:read`                                                                  |
| Limits     | same: `droplet_limit`, `floating_ip_limit`                                                                   | also `droplet:read`, `reserved_ip:read`                                         |
| Balance    | `GET /v2/customers/my/balance` → `month_to_date_balance, account_balance, month_to_date_usage, generated_at` | `billing:read`; strings; currency (USD likely) and negative meaning UNCONFIRMED |
| History    | `GET /v2/customers/my/billing_history`, `/invoices` (`per_page` ≤200)                                        | probably `billing:read` (UNCONFIRMED)                                           |
| Rate limit | 5000/h + 250/min burst; `ratelimit-limit/-remaining/-reset`, `retry-after`                                   |                                                                                 |

## Netlify — `https://api.netlify.com/api/v1`, `Authorization: Bearer <PAT>`

- `GET /user` → `id, full_name, email, site_count, created_at, last_login, login_providers`.
- `GET /accounts` (`/accounts/{id}`) → `id, name, slug, type_name, type_id, billing_email, billing_period, owner_ids, roles_allowed`; `capabilities.sites`, `capabilities.collaborators` `{included, used}` are the only documented usage.
- Bandwidth/credits: `GET /accounts/{slug}/bandwidth` only in forum answers, called undocumented (UNCONFIRMED); credits in the web UI only.
- 500/min; `X-RateLimit-*`; pages ≤100 with `Link`. SAML/SSO teams: the token sees the team only if "Allow access to my SAML-based Netlify team" was ticked.

## GitHub — `https://api.github.com`, `Authorization: Bearer <token>`, `X-GitHub-Api-Version`

| Need         | Endpoint → fields                                                                                                                                                                                                   | Token                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| User         | `GET /user` → `id, login, name, email, plan{name, space, private_repos, collaborators}`                                                                                                                             | classic `read:user`/`user` for the private reply                                                                  |
| Emails       | `GET /user/emails` → `email, primary, verified, visibility`                                                                                                                                                         | classic `user:email`; fine-grained "Email addresses" (read)                                                       |
| Rate limit   | `GET /rate_limit` → `resources.core/search/graphql… {limit, remaining, reset, used}`                                                                                                                                | free call; 5000/h for personal tokens                                                                             |
| Usage (user) | `GET /users/{u}/settings/billing/usage` (+ `/usage/summary`, `/premium_request/usage`, `/ai_credit/usage`) → `usageItems[]: product, sku, quantity, unitType, pricePerUnit, grossAmount, discountAmount, netAmount` | fine-grained "Plan" (read); classic UNCONFIRMED; `year/month/day`, last 24 months; enhanced billing platform only |
| Usage (org)  | `GET /organizations/{org}/settings/billing/usage`                                                                                                                                                                   | org admin; fine-grained "Administration" (read)                                                                   |
| Copilot      | `GET /orgs/{org}/copilot/billing` → `seat_breakdown.*, plan_type`                                                                                                                                                   | org owners; no endpoint for a personal Copilot plan                                                               |

No balance or credits endpoint. Classic tokens' scopes in `X-OAuth-Scopes` (UNCONFIRMED for classic).

## Doc URLs

- Vercel: https://vercel.com/docs/rest-api/user/get-the-user · https://vercel.com/docs/rest-api/teams/list-all-teams · https://vercel.com/docs/rest-api/billing/list-focus-billing-charges · https://vercel.com/docs/limits · https://vercel.com/docs/ai-gateway/sdks-and-apis/rest-api
- Cloudflare: https://developers.cloudflare.com/api/resources/user/subresources/tokens/methods/verify/ · https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/ · https://developers.cloudflare.com/api/resources/user/methods/get/ · https://developers.cloudflare.com/api/resources/accounts/methods/list/ · https://developers.cloudflare.com/api/resources/accounts/subresources/subscriptions/methods/get/ · https://developers.cloudflare.com/api/resources/billing/subresources/profiles/methods/get/ · https://developers.cloudflare.com/fundamentals/api/reference/limits/
- DigitalOcean: https://docs.digitalocean.com/reference/api/reference/account/ · https://docs.digitalocean.com/reference/api/reference/billing/ · https://docs.digitalocean.com/reference/api/scopes/
- Netlify: https://docs.netlify.com/api/get-started/ · https://open-api.netlify.com/
- GitHub: https://docs.github.com/en/rest/users/users · https://docs.github.com/en/rest/users/emails · https://docs.github.com/en/rest/rate-limit/rate-limit · https://docs.github.com/en/rest/billing/usage · https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens
