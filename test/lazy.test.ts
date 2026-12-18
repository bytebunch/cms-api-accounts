import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SERVICES } from '../src/services'

// A site imports the plugin's entry when it starts, and its admin entry with the admin's routes.
// Whatever they import comes along. So the checks, the keyring, the store, the services and the
// screens are imported inside functions: each loads the first time an administrator uses it, and
// the site's pages carry none of it. This keeps it so.
const source = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
const imports = (file: string) =>
  [...source(file).matchAll(/^(?:import|export) (type )?[^'"]*? from '([^']+)'/gms)]
    .filter(([, typeOnly]) => !typeOnly)
    .map(([, , from]) => from ?? '')

describe('what the plugin loads before it’s used', () => {
  it('its entry: the SDK, drizzle and its tables, and nothing else', () => {
    expect(imports('index.tsx')).toEqual(['@otwdesign/sdk', 'drizzle-orm', './migrations'])
    expect(imports('migrations.ts')).toEqual(['drizzle-orm'])
  })

  it('its admin entry: names, paths, menus and actions', () => {
    expect(imports('admin.tsx')).toEqual(['@otwdesign/sdk', './index'])
  })

  it('the rest is imported inside functions, on first use', () => {
    const admin = source('admin.tsx')
    for (const module of [
      './screens',
      './check',
      './keyring',
      './store',
      './services',
      './recipe-form',
    ]) {
      expect(admin, module).toContain(`import('${module}')`)
    }
  })

  it('a service’s code is imported only when that service is checked', () => {
    expect(imports('services/index.ts')).toEqual([])
    const list = source('services/index.ts')
    for (const service of SERVICES) expect(list).toContain(`load: () => import('./${service.id}')`)
  })
})
