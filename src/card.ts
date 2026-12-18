/**
 * What a check shows of an account: five sections, each a list of labelled values in words, or a
 * note saying why it has none. A card holds only what it shows: a service's answer is read field
 * by field into it, and nothing else of the answer is kept.
 */
export const SECTIONS = ['account', 'plan', 'usage', 'limits', 'balance'] as const
export type Section = (typeof SECTIONS)[number]

export const SECTION_TITLES: Record<Section, string> = {
  account: 'Account',
  plan: 'Plan',
  usage: 'Usage this month',
  limits: 'Limits',
  balance: 'Balance',
}

/** A labelled value before it is added: one left out when missing. */
export type Entry = readonly [label: string, value: string | number | null | undefined]

export interface CardItem {
  label: string
  value: string
}

export interface CardSection {
  items: CardItem[]
  /** Why the section is empty or partial: "not allowed for this key", "not available". */
  note: string | null
}

export interface Card {
  /** The service's id (or `custom:<id>` for a service of the owner's own). */
  service: string
  /** Its name as shown. */
  label: string
  sections: Record<Section, CardSection>
}

/** Notes a section can carry, worded once. */
export const NOTES = {
  notOffered: 'Not available from this service.',
  notAllowed: 'Not allowed for this key.',
  nothing: 'Nothing returned.',
  slowDown: 'The service asked to slow down: try again in a minute.',
} as const

/** The most items a section keeps: a long list (members, models) is cut, and says how many more. */
export const MAX_ITEMS = 25
/** The most characters of one value. */
export const MAX_VALUE = 300

/** Builds a card: each service says which sections it can give, and fills them. */
export class CardBuilder {
  readonly #sections: Record<Section, CardSection>
  readonly #offers: ReadonlySet<Section>

  constructor(offers: readonly Section[]) {
    this.#offers = new Set(offers)
    this.#sections = Object.fromEntries(
      SECTIONS.map((section) => [section, { items: [], note: null }]),
    ) as unknown as Record<Section, CardSection>
  }

  /** Adds a value; one that is missing (`null`, `undefined`, an empty string) is left out. */
  add(section: Section, label: string, value: string | number | null | undefined): void {
    if (value === null || value === undefined) return
    const text = String(value).trim()
    if (text === '') return
    const items = this.#sections[section].items
    if (items.length >= MAX_ITEMS) return
    items.push({ label: clip(label, 80), value: clip(text, MAX_VALUE) })
  }

  /** Adds a list of labelled values, keeping the first `MAX_ITEMS` and saying how many more. */
  addList(section: Section, entries: readonly Entry[]): void {
    const room = MAX_ITEMS - this.#sections[section].items.length
    for (const [label, value] of entries.slice(0, Math.max(0, room - 1))) {
      this.add(section, label, value)
    }
    const left = entries.length - Math.max(0, room - 1)
    if (left === 1) this.add(section, entries.at(-1)![0], entries.at(-1)![1])
    else if (left > 1) this.add(section, 'And', `${left} more`)
  }

  /** Says why a section is empty or partial; the first note given stands. */
  note(section: Section, text: string): void {
    this.#sections[section].note ??= text
  }

  build(service: string, label: string): Card {
    const sections = {} as Record<Section, CardSection>
    for (const section of SECTIONS) {
      const { items, note } = this.#sections[section]
      sections[section] = {
        items: [...items],
        note:
          note ??
          (!this.#offers.has(section)
            ? NOTES.notOffered
            : items.length === 0
              ? NOTES.nothing
              : null),
      }
    }
    return { service, label, sections }
  }
}

function clip(text: string, max: number): string {
  // Control characters a service could send are no part of what is shown.
  // eslint-disable-next-line no-control-regex -- matching control characters is the point: they're replaced
  const plain = text.replace(/[\u0000-\u001f\u007f]+/g, ' ')
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain
}
