# Messaging and email: what one key can read (official docs, 2026-12-18; no API was called)

Every service gives an account id or name and some usage or limit. Credit balance in emails: SendGrid, Brevo. Balance in money: Twilio only. Resend: no email or plan. Mailgun: an email only for one key type, no plan.

## Twilio — `https://api.twilio.com/2010-04-01`, HTTP Basic

| Item    | Endpoint and fields                                                                                                                                                                                                              | Credential                                                                         |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Account | `GET /Accounts/{AC sid}.json` → `sid, friendly_name` (defaults to the owner's email), `status` (active/suspended/closed), `type` (Trial/Full), `owner_account_sid, date_created`. **Also `auth_token`: never show or store it.** | Account SID + Auth Token, or a Main API key (Standard keys are denied `/Accounts`) |
| Balance | `GET /Accounts/{sid}/Balance.json` → `account_sid, balance` (string), `currency`                                                                                                                                                 | SID + Auth Token; Standard key UNCONFIRMED                                         |
| Usage   | `GET /Accounts/{sid}/Usage/Records/{ThisMonth,LastMonth,Today,…}.json` → per `category`: `count/count_unit, usage/usage_unit, price/price_unit`                                                                                  | SID + token or API key; restricted keys need "Usage Records"                       |
| Limits  | none; 429 = concurrency limit; no headers                                                                                                                                                                                        | —                                                                                  |

The Account SID is always in the path, even with an API key (SK…). `IncludeSubaccounts` defaults true. PageSize default 50, max 1000, follow `next_page_uri`. Subaccounts have no balance; balance can lag (UNCONFIRMED from the reference page).

## SendGrid — `https://api.sendgrid.com` (EU subusers `https://api.eu.sendgrid.com`), `Authorization: Bearer <key>`

| Item         | Endpoint and fields                                                                                         | Scope               |
| ------------ | ----------------------------------------------------------------------------------------------------------- | ------------------- |
| Email        | `GET /v3/user/email` → `email`                                                                              | `user.email.read`   |
| Profile      | `GET /v3/user/profile` → names, `company`, address, `phone`, `website`                                      | `user.profile.read` |
| Account type | `GET /v3/user/account` → `type` (free/paid), `reputation`                                                   | `user.account.read` |
| Credits      | `GET /v3/user/credits` → `remain, total, used, overage` (emails), `last_reset, next_reset, reset_frequency` | `user.credits.read` |
| Usage        | `GET /v3/stats?start_date=YYYY-MM-DD&aggregated_by=month` → `requests, delivered, bounces…`                 | `stats.read`        |
| Key scopes   | `GET /v3/scopes` → `scopes[]`                                                                               | any key             |
| Rate limit   | `X-RateLimit-Limit/-Remaining/-Reset` per endpoint (reset unit UNCONFIRMED)                                 |                     |

No plan name in the API (free/paid only). A Mail Send key gets 403 everywhere above: call `/v3/scopes` first, then only what the key allows.

## Resend — `https://api.resend.com`, `Authorization: Bearer re_…`

- Account, email, plan: **none**.
- `GET /usage` (since 2026-10-01; full_access key): `emails.daily`, `emails.monthly` each `{used, limit, sent, received, resets_at}`; also `contacts, segments, broadcasts, domains, ai_credits, automation_runs`, `rate_limit{limit, duration}`; `limit: null` = no cap.
- `GET /domains`, `GET /api-keys` (full_access).
- Headers: `ratelimit-limit/-remaining/-reset` (s), `retry-after`, `x-resend-monthly-quota`, `x-resend-daily-quota` (Free plan).
- A `User-Agent` header is required (else 403, error 1010). Default 10 req/s per team. A sending_access key can only send.

## Mailgun — `https://api.mailgun.net` (US) or `https://api.eu.mailgun.net` (EU); Basic, user `api`, password = key

| Item          | Endpoint and fields                                                                                                                                                    | Key                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Owner         | `GET /v5/users/me` → `id, name, email, role, account_id, is_master, activated, tfa_enabled`                                                                            | a key with a `user_id` (typically "web" kind); primary account key UNCONFIRMED |
| Plan          | none (Account Management only has `PUT /v5/accounts`…)                                                                                                                 | —                                                                              |
| Monthly limit | `GET /v5/accounts/limit/custom/monthly` → `limit` + current count                                                                                                      | account key                                                                    |
| Usage         | `POST /v1/analytics/usage/metrics` (JSON `start, end, resolution, metrics`) → `processed_count, email_validation_count, …`; sending stats `POST /v1/analytics/metrics` | account key                                                                    |
| Rate limit    | `X-RateLimit-Limit/-Remaining/-Reset` (ms); 300 req/s default; metrics 500 per 10 s                                                                                    |                                                                                |

The region is the user's choice: a US key fails on the EU host. Domain sending keys can only POST `/messages`. Key kinds and roles UNCONFIRMED.

## Brevo — `https://api.brevo.com/v3`, header `api-key: <key>`

- `GET /v3/account` → `organization_id, user_id, email, firstName, lastName, companyName, address, enterprise`; `plan[]`: `type` (payAsYouGo/free/subscription/sms), `creditsType` (sendLimit), `credits` (remaining, float), `startDate/endDate`; `planVerticals[]`: `planCategory, name, status, users, credits`.
- Rate limit headers `x-sib-ratelimit-limit/-remaining/-reset` (s); 100/200/600 per hour by plan (whether `/account` is in that tier UNCONFIRMED).
- **Drop `relay.data.userName` (the SMTP login) and `marketingAutomation.key`; never store or show them.**
- IP security can block unknown source IPs even with a valid key (401): Vercel's changing outbound IPs will hit it. An SMTP key (xsmtpsib-…) is not an API key.

## For the plugin's design

- Extra fields: Twilio's Account SID; Mailgun's region.
- Strip secrets before the last result is saved: Twilio `auth_token`; Brevo relay login and automation key; Cloudflare's masked card fields.
- Partial results: with a scoped key (SendGrid, restricted Twilio, Mailgun non-user keys) show what each endpoint returned and mark 403s "not allowed for this key".
- None of these calls is billed; each counts against that service's rate limit.

## Doc URLs

- Twilio: https://www.twilio.com/docs/iam/api/account · https://www.twilio.com/docs/iam/api-keys · https://www.twilio.com/docs/iam/api-keys/restricted-api-keys · https://www.twilio.com/docs/usage/api/usage-record · https://twilio.com/blog/check-twilio-account-balance-javascript
- SendGrid: https://www.twilio.com/docs/sendgrid/api-reference/users-api/retrieve-your-account-email-address · …/get-a-users-profile · …/get-a-users-account-information · …/retrieve-your-credit-balance · https://www.twilio.com/docs/sendgrid/api-reference/stats/retrieve-global-email-statistics · https://www.twilio.com/docs/sendgrid/api-reference/api-key-permissions/api-key-permissions · https://www.twilio.com/docs/sendgrid/api-reference/how-to-use-the-sendgrid-v3-api/rate-limits
- Resend: https://resend.com/docs/api-reference/introduction · https://resend.com/docs/api-reference/rate-limit · https://resend.com/docs/api-reference/usage/retrieve-usage
- Mailgun: https://documentation.mailgun.com/docs/mailgun/api-reference/api-overview · …/authentication · …/send/mailgun/users/get-v5-users-me · …/send/mailgun/account-management · …/send/mailgun/metrics/post-v1-analytics-usage-metrics
- Brevo: https://developers.brevo.com/reference/getaccount · https://developers.brevo.com/docs/api-limits · https://developers.brevo.com/docs/limit-headers · https://developers.brevo.com/docs/ip-security
