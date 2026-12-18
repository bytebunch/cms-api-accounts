# AI services: what one key can read (official docs, 2026-12-18; no API was called)

Only OpenRouter (with a management key) and DeepSeek document an account balance.

## Anthropic — `https://api.anthropic.com`

Auth `Authorization: Bearer <key>` (`x-api-key` legacy); `anthropic-version` required (examples `2026-10-21`).

| Need            | Endpoint                                                                   | Key   | Notes                                                                                                                                                                                                                                                                                                                 |
| --------------- | -------------------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Org id, name    | `GET /v1/organizations/me`                                                 | any   | `id`, `name`, `type`; every response carries `anthropic-organization-id`, `anthropic-workspace-id`                                                                                                                                                                                                                    |
| Members, emails | `GET /v1/organizations/users`                                              | admin | `email`, `name`, `role`, `added_at`; ≤1000/page, `after_id`                                                                                                                                                                                                                                                           |
| Rate limits     | `GET /v1/organizations/rate_limits`                                        | admin | `limits[{type,value}]` (RPM, ITPM, OTPM); no usage tier (Console only)                                                                                                                                                                                                                                                |
| Usage, cost     | `GET /v1/organizations/analytics/usage`, `/analytics/cost`                 | admin | beta `anthropic-beta: analytics-usage-cost-2026-08-24`; `starting_at` ≥ 2026-01-01 and within 365 days; ≤31 days per request; `ending_at` required with `time_bucket_width`; cost = decimal strings in CENTS (6 places); lag ≤24 h (`data_refreshed_at`). Legacy `/usage_report/messages`, `/cost_report` still work. |
| Spend limits    | `GET /v1/organizations/spend_limits` (beta `spend-limit-reads-2026-09-26`) | —     | Claude Enterprise only                                                                                                                                                                                                                                                                                                |
| Balance         | none                                                                       | —     | confirmed                                                                                                                                                                                                                                                                                                             |

Gotchas: individual Console accounts can't make Admin keys; claude.ai Team orgs have no Admin API; org-scoped personal or service-account keys and `org:admin` OAuth tokens also work; poll at most once a minute. Rate-limit headers on a free call: UNCONFIRMED (`count_tokens` has its own limits, so its headers would describe those).

## OpenAI — `https://api.openai.com/v1`, `Authorization: Bearer`

| Need          | Endpoint                                                      | Key                         | Notes                                                                                                                                   |
| ------------- | ------------------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Org           | `GET /organization`                                           | admin (`organization.read`) | `id`, `name`, `title`, `personal`, `created_at`; no email or tier                                                                       |
| Users, emails | `GET /organization/users`                                     | admin                       | `email`, `name`, `role`; 1–100/page, `after`                                                                                            |
| Rate limits   | `GET /organization/projects/{id}/rate_limits`                 | admin                       | per model `max_requests_per_1_minute`, `max_tokens_per_1_minute`…; project ids from `GET /organization/projects`                        |
| Spend cap     | `GET /organization/projects/{id}/spend_limit`                 | admin                       | `threshold_amount` in cents, USD, monthly                                                                                               |
| Costs         | `GET /organization/costs`                                     | admin                       | `start_time` (Unix s) required; `1d` buckets only; limit 1–180 (default 7); `amount.value` + `currency` (dollars probably: UNCONFIRMED) |
| Usage         | `GET /organization/usage/completions` (+ embeddings, images…) | admin                       | `start_time` required; `1m`≤1440, `1h`≤168, `1d`≤31; `input_tokens`, `output_tokens`, `num_model_requests`; `next_page`                 |
| Balance       | none official                                                 | —                           | `/dashboard/billing/credit_grants` takes only a browser session key                                                                     |

An ordinary key has no account endpoint (only the `openai-organization` response header). `x-ratelimit-*` headers "can" come back; on `GET /v1/models`: UNCONFIRMED. Usage tier: dashboard only.

## OpenRouter — `https://openrouter.ai/api/v1`, `Authorization: Bearer`

- `GET /key` (any key): `label`, `limit`, `limit_remaining`, `limit_reset`, `usage` (+ daily/weekly/monthly), `byok_usage*`, `is_free_tier`, `is_management_key`, `budgets[]`, `effective_budget`, `free_model_daily_requests{used,limit,remaining}`, `expires_at`, `organization_id`, `workspace_id`. USD. Per-key spend, not the account's balance.
- `GET /credits` (account-level management key, or an org admin/owner's personal key): `total_credits`, `total_usage`; balance = difference. 403 for workspace management keys and inference keys.
- No email. `rate_limit` deprecated. `/auth/key` not in current docs (UNCONFIRMED).

## ElevenLabs — `https://api.elevenlabs.io`, header `xi-api-key`

Regional hosts: `api.us`, `api.eu.residency`, `api.in.residency`, `api.sg.residency`.

- `GET /v1/user`: `user_id`, `workspace_id`, `email`, `first_name`, `created_at`, `seat_type`, `xi_api_key_preview`, embedded `subscription`.
- `GET /v1/user/subscription`: `tier`, `status`, `billing_period`, `currency`, `character_count`, `character_limit`, `next_character_count_reset_unix`, `current_overage{amount,currency}`, `voice_slots_used`, `voice_limit`, `open_invoices[].amount_due_cents`, `next_invoice`.
- Keys can be restricted to endpoints; the `user_read` permission is probably what `/v1/user` needs (UNCONFIRMED).

## DeepSeek — `https://api.deepseek.com`, `Authorization: Bearer`

- `GET /user/balance`: `is_available`, `balance_infos[{currency (CNY|USD), total_balance, granted_balance, topped_up_balance}]`, amounts as strings.
- Nothing else (no account, email, usage, tier). Only concurrency limits; no rate-limit headers documented.

## Replicate — `https://api.replicate.com/v1`, `Authorization: Bearer`

- `GET /account`: `type` (user|organization), `username`, `name`, `github_url`. No email.
- No billing, credits or usage API. Limits: 600/min creating predictions, 3000/min otherwise; no headers documented.

## Doc URLs

- Anthropic: https://platform.claude.com/docs/en/api/organization/retrieve · https://platform.claude.com/docs/en/api/beta/organization/users · https://platform.claude.com/docs/en/manage-claude/usage-cost-analytics-api · https://platform.claude.com/docs/en/manage-claude/usage-cost-api · https://platform.claude.com/docs/en/manage-claude/rate-limits-api · https://platform.claude.com/docs/en/api/rate-limits · https://platform.claude.com/docs/en/manage-claude/spend-limits-api
- OpenAI: https://developers.openai.com/api/reference/resources/admin/subresources/organization/methods/retrieve.md · …/organization/subresources/users/methods/list.md · …/projects/subresources/rate_limits/methods/list_rate_limits.md · …/projects/subresources/spend_limit/methods/retrieve.md · https://developers.openai.com/api/docs/guides/rate-limits.md
- OpenRouter: https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key · https://openrouter.ai/docs/api/api-reference/credits/get-remaining-credits
- ElevenLabs: https://elevenlabs.io/docs/api-reference/user/get · https://elevenlabs.io/docs/api-reference/user/subscription/get
- DeepSeek: https://api-docs.deepseek.com/api/get-user-balance
- Replicate: https://replicate.com/docs/reference/http#account.get
