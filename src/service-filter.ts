/** A service the check form offers: what the form sends for it, and its name. */
export interface ServiceOption {
  value: string
  label: string
}

/** Services under a heading: "AI", "Hosting and cloud", "Custom services". */
export interface ServiceGroup {
  label: string
  options: readonly ServiceOption[]
}

/** What a search shows: the groups left, each option numbered in list order, and the options. */
export interface Matches {
  groups: { label: string; options: (ServiceOption & { index: number })[] }[]
  options: ServiceOption[]
}

/** Case and accents aside: "Café" is found by "cafe". */
const fold = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * The services whose names have every word typed, in any order ("gateway vercel" finds "Vercel AI
 * Gateway"), kept in their groups; a group with none left is dropped. Nothing typed is everything.
 */
export function matching(groups: readonly ServiceGroup[], typed: string): Matches {
  const words = fold(typed).split(/\s+/).filter(Boolean)
  const options: ServiceOption[] = []
  const found: Matches['groups'] = []
  for (const group of groups) {
    const kept = group.options.filter((option) => {
      const name = fold(option.label)
      return words.every((word) => name.includes(word))
    })
    if (kept.length === 0) continue
    found.push({
      label: group.label,
      options: kept.map((option) => ({ ...option, index: options.push(option) - 1 })),
    })
  }
  return { groups: found, options }
}
