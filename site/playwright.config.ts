import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

const PORT = 3520
/** The stand-in for a service's API, which the custom service the test adds asks. */
export const SERVICE_PORT = 3521
export const SERVICE_URL = `https://localhost:${SERVICE_PORT}`
/** The key the stand-in takes: test data, not a secret. */
export const SERVICE_KEY = 'e2e-service-key-1234'
const SITE = `http://localhost:${PORT}`
const TLS = '.data/e2e-tls'

// A certificate for the stand-in, made once on this machine: the site trusts it, nothing else
// does. Made here, before either server starts, so the site's server reads it as it starts.
if (!existsSync(`${TLS}/cert.pem`)) {
  mkdirSync(TLS, { recursive: true })
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:prime256v1',
      '-nodes',
      '-keyout',
      `${TLS}/key.pem`,
      '-out',
      `${TLS}/cert.pem`,
      '-days',
      '30',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost,IP:127.0.0.1',
    ],
    { stdio: 'ignore' },
  )
}

export default defineConfig({
  testDir: './e2e',
  // One server on one embedded database, set up by the first test.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: SITE,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node e2e/fake-service.mjs',
      url: `${SERVICE_URL}/health`,
      ignoreHTTPSErrors: true,
      reuseExistingServer: false,
      env: {
        FAKE_SERVICE_PORT: String(SERVICE_PORT),
        FAKE_SERVICE_KEY: SERVICE_KEY,
        FAKE_SERVICE_TLS_DIR: TLS,
      },
    },
    {
      // A fresh database each run, so the first visit sets the site up.
      command: `node -e "fs.rmSync('.data/e2e', { recursive: true, force: true })" && pnpm build && pnpm start --port ${PORT}`,
      url: SITE,
      reuseExistingServer: !process.env.CI,
      timeout: 300_000,
      env: {
        CMS_DATA_DIR: '.data/e2e',
        DATABASE_URL: '',
        SITE_URL: SITE,
        // The stand-in is on this machine: the guarded fetch may reach it on this test site only.
        CMS_ALLOW_PRIVATE_ADDRESSES: '1',
        NODE_EXTRA_CA_CERTS: `${TLS}/cert.pem`,
        // A test keyring, as a deploy sets its own: the last key is kept, sealed with it.
        API_ACCOUNTS_ENCRYPTION_KEYS: 'v1:ZTJlLW9ubHktbm90LWEtc2VjcmV0LTMyLWJ5dGVzLiE=',
      },
    },
  ],
})
