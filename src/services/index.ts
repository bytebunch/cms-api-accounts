import type { Section } from '../card'
import type { ServiceField, ServiceModule } from './kit'

export type ServiceGroup = 'AI' | 'Hosting and cloud' | 'Messaging and email'

/** What the form and the card need to know of a service; its code is imported only to check. */
export interface ServiceInfo {
  id: string
  label: string
  group: ServiceGroup
  /** What the key field is called for this service. */
  keyLabel: string
  keyHelp: string
  fields: readonly ServiceField[]
  /** The sections its API can fill; the others say "Not available from this service." */
  offers: readonly Section[]
  load: () => Promise<ServiceModule>
}

const ACCOUNT_SID: ServiceField = {
  name: 'accountSid',
  label: 'Account SID',
  required: true,
  pattern: /^AC[0-9a-f]{32}$/,
  help: 'From the Twilio Console’s Account Info: AC followed by 32 letters and digits.',
}

const MAILGUN_REGION: ServiceField = {
  name: 'region',
  label: 'Region',
  required: true,
  options: [
    { value: 'us', label: 'US (api.mailgun.net)' },
    { value: 'eu', label: 'EU (api.eu.mailgun.net)' },
  ],
  pattern: /^(us|eu)$/,
  help: 'Where the Mailgun account was opened: a key works only in its own region.',
}

const CLOUDFLARE_ACCOUNT: ServiceField = {
  name: 'accountId',
  label: 'Account ID',
  required: false,
  pattern: /^[0-9a-f]{32}$/,
  help: 'Needed for an account token (cfat_…); a user token finds its accounts itself. From the dashboard’s account home, 32 letters and digits.',
}

export const SERVICES: readonly ServiceInfo[] = [
  {
    id: 'claude',
    label: 'Claude (Anthropic)',
    group: 'AI',
    keyLabel: 'API key or Admin API key',
    keyHelp:
      'An ordinary key (sk-ant-api…) shows the organization only. An Admin key (sk-ant-admin…) also shows its admins, this month’s tokens and cost by model, and the rate limits.',
    fields: [],
    offers: ['account', 'usage', 'limits'],
    load: () => import('./claude'),
  },
  {
    id: 'openai',
    label: 'OpenAI',
    group: 'AI',
    keyLabel: 'API key or Admin API key',
    keyHelp:
      'Any key shows whose it is, its organization and its role there. An Admin key (sk-admin-…), from the organization’s Admin keys page, also shows the members, this month’s cost and tokens, and the rate limits.',
    fields: [],
    offers: ['account', 'usage', 'limits'],
    load: () => import('./openai'),
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    group: 'AI',
    keyLabel: 'API key',
    keyHelp:
      'Any key shows its own spend and limit. The account’s credits need a management key, or an admin’s own key.',
    fields: [],
    offers: ['account', 'usage', 'limits', 'balance'],
    load: () => import('./openrouter'),
  },
  {
    id: 'elevenlabs',
    label: 'ElevenLabs',
    group: 'AI',
    keyLabel: 'API key',
    keyHelp: 'A key allowed to read the user (User: Read), from the API keys page.',
    fields: [],
    offers: ['account', 'plan', 'usage', 'limits'],
    load: () => import('./elevenlabs'),
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    group: 'AI',
    keyLabel: 'API key',
    keyHelp: 'DeepSeek’s API shows the balance only.',
    fields: [],
    offers: ['balance'],
    load: () => import('./deepseek'),
  },
  {
    id: 'replicate',
    label: 'Replicate',
    group: 'AI',
    keyLabel: 'API token',
    keyHelp: 'Replicate’s API shows the account’s name only: no billing or usage.',
    fields: [],
    offers: ['account'],
    load: () => import('./replicate'),
  },
  {
    id: 'vercel-ai-gateway',
    label: 'Vercel AI Gateway',
    group: 'AI',
    keyLabel: 'AI Gateway API key',
    keyHelp: 'A key from the AI Gateway’s API keys page, not a Vercel access token.',
    fields: [],
    offers: ['balance'],
    load: () => import('./vercel-ai-gateway'),
  },
  {
    id: 'vercel',
    label: 'Vercel',
    group: 'Hosting and cloud',
    keyLabel: 'Access token',
    keyHelp: 'From Account Settings › Tokens. Charges need a role that can see billing.',
    fields: [],
    offers: ['account', 'plan', 'usage', 'limits'],
    load: () => import('./vercel'),
  },
  {
    id: 'cloudflare',
    label: 'Cloudflare',
    group: 'Hosting and cloud',
    keyLabel: 'API token',
    keyHelp:
      'A user or account API token. Its email needs User Details: Read; the plan and balance need Billing: Read.',
    fields: [CLOUDFLARE_ACCOUNT],
    offers: ['account', 'plan', 'limits', 'balance'],
    load: () => import('./cloudflare'),
  },
  {
    id: 'digitalocean',
    label: 'DigitalOcean',
    group: 'Hosting and cloud',
    keyLabel: 'Personal access token',
    keyHelp: 'A read-only token is enough; the balance needs the billing:read scope.',
    fields: [],
    offers: ['account', 'usage', 'limits', 'balance'],
    load: () => import('./digitalocean'),
  },
  {
    id: 'netlify',
    label: 'Netlify',
    group: 'Hosting and cloud',
    keyLabel: 'Personal access token',
    keyHelp: 'From User settings › Applications. Netlify’s API has no usage or credits.',
    fields: [],
    offers: ['account', 'plan', 'limits'],
    load: () => import('./netlify'),
  },
  {
    id: 'github',
    label: 'GitHub',
    group: 'Hosting and cloud',
    keyLabel: 'Personal access token',
    keyHelp:
      'Classic or fine-grained. The billing usage needs a fine-grained token with Plan: Read; the email needs Email addresses: Read.',
    fields: [],
    offers: ['account', 'plan', 'usage', 'limits'],
    load: () => import('./github'),
  },
  {
    id: 'twilio',
    label: 'Twilio',
    group: 'Messaging and email',
    keyLabel: 'Auth Token',
    keyHelp: 'The account’s Auth Token, from the Console’s Account Info.',
    fields: [ACCOUNT_SID],
    offers: ['account', 'usage', 'balance'],
    load: () => import('./twilio'),
  },
  {
    id: 'sendgrid',
    label: 'SendGrid',
    group: 'Messaging and email',
    keyLabel: 'API key',
    keyHelp: 'A key with read access shows the most; a Mail Send key shows only that it works.',
    fields: [],
    offers: ['account', 'plan', 'usage', 'limits', 'balance'],
    load: () => import('./sendgrid'),
  },
  {
    id: 'resend',
    label: 'Resend',
    group: 'Messaging and email',
    keyLabel: 'API key (full access)',
    keyHelp: 'A full-access key: a sending key can only send. Resend’s API has no account or plan.',
    fields: [],
    offers: ['usage', 'limits'],
    load: () => import('./resend'),
  },
  {
    id: 'mailgun',
    label: 'Mailgun',
    group: 'Messaging and email',
    keyLabel: 'API key',
    keyHelp: 'An account API key, not a domain sending key. Mailgun’s API has no plan.',
    fields: [MAILGUN_REGION],
    offers: ['account', 'limits'],
    load: () => import('./mailgun'),
  },
  {
    id: 'brevo',
    label: 'Brevo',
    group: 'Messaging and email',
    keyLabel: 'API key',
    keyHelp:
      'An API key (xkeysib-…), not an SMTP key. If Brevo’s IP security is on, this server’s address must be allowed.',
    fields: [],
    offers: ['account', 'plan', 'balance'],
    load: () => import('./brevo'),
  },
]

export function serviceById(id: string): ServiceInfo | undefined {
  return SERVICES.find((service) => service.id === id)
}
