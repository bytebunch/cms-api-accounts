'use client'

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import { matching, type ServiceGroup } from './service-filter'

/**
 * The service list as a box to search in (an ARIA combobox): what's typed narrows the list to the
 * services whose names have every word of it, and a service taken (a click, or the arrow keys and
 * Enter) is chosen in the form's own select, hidden beside it. Escape, or leaving the box, puts
 * back the name of what is chosen.
 */
export default function ServiceSearch({
  id,
  groups,
  current,
  onChoose,
  onReady,
}: {
  /** The box's id: the field's label names it. */
  id: string
  groups: readonly ServiceGroup[]
  /** What the form's select has chosen. */
  current: () => string
  /** Chooses a service in the form's select. */
  onChoose: (value: string) => void
  /** Called as the box is first drawn, before the browser paints: the select can hide. */
  onReady: () => void
}) {
  const listId = useId()
  const [chosen, setChosen] = useState(current)
  // What's been typed since the list opened; null shows every service, under the chosen one's name.
  const [typed, setTyped] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  useLayoutEffect(onReady, [onReady])

  const all = useMemo(() => matching(groups, ''), [groups])
  const found = useMemo(() => matching(groups, typed ?? ''), [groups, typed])
  const expanded = open && found.options.length > 0

  useEffect(() => {
    if (expanded)
      document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [expanded, active, listId])

  function show() {
    setOpen(true)
    setTyped(null)
    setActive(
      Math.max(
        0,
        all.options.findIndex((option) => option.value === chosen),
      ),
    )
  }

  function close() {
    setOpen(false)
    setTyped(null)
  }

  function take(value: string) {
    onChoose(value)
    setChosen(value)
    close()
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const count = found.options.length
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) return show()
      if (count > 0)
        setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : count - 1)) % count)
    } else if (event.key === 'Enter' && open) {
      // Taken from the list, not sent with the form.
      event.preventDefault()
      const option = found.options[active]
      if (option) take(option.value)
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      close()
    }
  }

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    setTyped(event.target.value)
    setOpen(true)
    setActive(0)
  }

  function onClick(event: MouseEvent<HTMLInputElement>) {
    if (open) return
    show()
    // Typing then replaces the chosen service's name rather than adding to it.
    event.currentTarget.select()
  }

  const name = all.options.find((option) => option.value === chosen)?.label ?? ''
  const count = found.options.length
  return (
    <div className="api-accounts-search">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={expanded ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder="Search services"
        value={typed ?? name}
        onChange={onChange}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onBlur={close}
      />
      {/* A press in the list keeps the box focused, so leaving the box is what closes the list. */}
      <div
        className="api-accounts-search-list"
        hidden={!open}
        onMouseDown={(event) => event.preventDefault()}
      >
        <div id={listId} role="listbox" aria-label="Services">
          {found.groups.map((group) => (
            <div key={group.label} role="group" aria-label={group.label}>
              <div className="api-accounts-search-group" aria-hidden="true">
                {group.label}
              </div>
              {group.options.map((option) => (
                <div
                  key={option.value}
                  id={`${listId}-${option.index}`}
                  role="option"
                  aria-selected={option.value === chosen}
                  className={option.index === active ? 'is-active' : undefined}
                  onMouseMove={() => setActive(option.index)}
                  onClick={() => take(option.value)}
                >
                  {option.label}
                </div>
              ))}
            </div>
          ))}
        </div>
        {count === 0 && <p className="api-accounts-search-none">No service matches “{typed}”.</p>}
      </div>
      <span className="screen-reader-text" role="status">
        {open && typed !== null
          ? count === 0
            ? 'No service matches.'
            : `${count} ${count === 1 ? 'service' : 'services'}`
          : ''}
      </span>
    </div>
  )
}
