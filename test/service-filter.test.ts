import { describe, expect, it } from 'vitest'
import { matching, type ServiceGroup } from '../src/service-filter'

const GROUPS: ServiceGroup[] = [
  {
    label: 'AI',
    options: [
      { value: 'claude', label: 'Claude (Anthropic)' },
      { value: 'openai', label: 'OpenAI' },
      { value: 'openrouter', label: 'OpenRouter' },
      { value: 'vercel-ai-gateway', label: 'Vercel AI Gateway' },
    ],
  },
  {
    label: 'Hosting and cloud',
    options: [
      { value: 'vercel', label: 'Vercel' },
      { value: 'github', label: 'GitHub' },
    ],
  },
  { label: 'Custom services', options: [{ value: 'custom:1', label: 'Café Billing' }] },
]

const names = (typed: string) => matching(GROUPS, typed).options.map((option) => option.label)

describe('searching the service list', () => {
  it('nothing typed, or only spaces, is every service, numbered in list order', () => {
    for (const typed of ['', '   ']) {
      const found = matching(GROUPS, typed)
      expect(found.options).toHaveLength(7)
      expect(found.groups.map((group) => group.label)).toEqual([
        'AI',
        'Hosting and cloud',
        'Custom services',
      ])
      expect(found.groups.flatMap((group) => group.options.map((option) => option.index))).toEqual([
        0, 1, 2, 3, 4, 5, 6,
      ])
    }
  })

  it('finds a name by any part of it, whatever the case', () => {
    expect(names('open')).toEqual(['OpenAI', 'OpenRouter'])
    expect(names('ROUTER')).toEqual(['OpenRouter'])
    expect(names('hub')).toEqual(['GitHub'])
  })

  it('every word typed must be in the name, in any order', () => {
    expect(names('vercel gateway')).toEqual(['Vercel AI Gateway'])
    expect(names('gateway  vercel')).toEqual(['Vercel AI Gateway'])
    expect(names('vercel')).toEqual(['Vercel AI Gateway', 'Vercel'])
    expect(names('vercel github')).toEqual([])
  })

  it('drops a group with nothing left, and numbers what is left across groups', () => {
    const found = matching(GROUPS, 'vercel')
    expect(found.groups).toEqual([
      {
        label: 'AI',
        options: [{ value: 'vercel-ai-gateway', label: 'Vercel AI Gateway', index: 0 }],
      },
      { label: 'Hosting and cloud', options: [{ value: 'vercel', label: 'Vercel', index: 1 }] },
    ])
  })

  it('accents aside: a custom service named “Café” is found by “cafe”, and the other way', () => {
    expect(names('cafe')).toEqual(['Café Billing'])
    expect(
      matching([{ label: 'X', options: [{ value: 'x', label: 'Cafe' }] }], 'café').options,
    ).toHaveLength(1)
  })

  it('something that matches nothing is no groups and no options', () => {
    expect(matching(GROUPS, 'zzz')).toEqual({ groups: [], options: [] })
  })
})
