'use client'

import { lazy, Suspense, useCallback, useRef, useState, useSyncExternalStore } from 'react'
import type { ServiceGroup } from './service-filter'

// The search box's code is a chunk of its own, fetched only where the list is shown. Next.js
// sends every admin screen each client component the admin's modules can reach, shown or not, so
// this wrapper is what the other screens carry: it imports nothing of the plugin's but a type.
const ServiceSearch = lazy(() => import('./service-search'))

const never = () => () => {}

/**
 * The service to check: a plain select as the page arrives, and for as long as there's no script;
 * a box to search in once there is. The select stays in the form either way, hidden behind the
 * box: it's what the form sends, and what the style rules that show each service's own fields read.
 */
export function ServiceSelect({
  id,
  name,
  groups,
  defaultValue,
}: {
  id: string
  name: string
  groups: readonly ServiceGroup[]
  defaultValue: string
}) {
  const select = useRef<HTMLSelectElement>(null)
  const [searchable, setSearchable] = useState(false)
  const ready = useCallback(() => setSearchable(true), [])
  // What the select has: a person may have changed it while the search's code was on its way.
  const current = useCallback(() => select.current?.value ?? defaultValue, [defaultValue])
  // A service taken in the search is chosen here, with the event a person's choice would fire.
  const choose = useCallback((value: string) => {
    const element = select.current
    if (!element || element.value === value) return
    element.value = value
    element.dispatchEvent(new Event('change', { bubbles: true }))
  }, [])
  // False on the server and while the page hydrates, true from then on.
  const inBrowser = useSyncExternalStore(
    never,
    () => true,
    () => false,
  )
  return (
    <>
      <select
        ref={select}
        id={searchable ? undefined : id}
        name={name}
        defaultValue={defaultValue}
        hidden={searchable}
      >
        {groups.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {inBrowser && (
        <Suspense fallback={null}>
          <ServiceSearch
            id={id}
            groups={groups}
            current={current}
            onChoose={choose}
            onReady={ready}
          />
        </Suspense>
      )}
    </>
  )
}
