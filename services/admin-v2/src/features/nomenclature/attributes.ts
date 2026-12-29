/** Characteristics of a group and their colours. Plain TS. */
import type { Swatches } from './types'

export interface Attributed {
  attributes: string[]
  swatches: Swatches
}
export interface WithValues {
  attributes?: Record<string, string>
}

/** null — the name is empty, repeats another one or there are ten already */
export function addAttribute(v: Attributed, name: string): Attributed | null {
  const n = name.trim()
  if (!n || v.attributes.length >= 10 || v.attributes.some((k) => k.toLowerCase() === n.toLowerCase())) return null
  return { ...v, attributes: [...v.attributes, n] }
}

const without = (s: Swatches, key: string): Swatches => Object.fromEntries(Object.entries(s).filter(([k]) => k !== key))

export const removeAttribute = (v: Attributed, key: string): Attributed => ({ attributes: v.attributes.filter((k) => k !== key), swatches: without(v.swatches, key) })

/** values the items of the group already have, in their order */
export function attributeValuesOf(items: WithValues[], key: string): string[] {
  return [...new Set(items.map((i) => i.attributes?.[key] ?? '').filter(Boolean))]
}

/** the same and the values that have a colour but no item yet */
export const colorValues = (v: Attributed, items: WithValues[], key: string): string[] => [...new Set([...Object.keys(v.swatches[key] ?? {}), ...attributeValuesOf(items, key)])]

export function toggleColors(v: Attributed, items: WithValues[], key: string, on: boolean): Attributed {
  if (!on) return { ...v, swatches: without(v.swatches, key) }
  return { ...v, swatches: { ...v.swatches, [key]: Object.fromEntries(attributeValuesOf(items, key).map((x) => [x, ['#ffffff']])) } }
}

/** no colours — the value has none */
export function setColors(v: Attributed, key: string, value: string, colors: string[]): Attributed {
  const own = Object.fromEntries(Object.entries({ ...v.swatches[key], [value]: colors }).filter(([, c]) => c.length > 0))
  return { ...v, swatches: { ...v.swatches, [key]: own } }
}
