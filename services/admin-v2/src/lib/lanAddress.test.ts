import { afterEach, expect, it, vi } from 'vitest'

import { fillInsecure } from '@/lib/lanAddress'

afterEach(() => vi.unstubAllGlobals())

it('gives ids of new rows where the browser has none', () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
  fillInsecure()
  const ids = Array.from({ length: 100 }, () => crypto.randomUUID())
  expect(new Set(ids).size).toBe(100)
  for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})

it('leaves the own functions of the browser', () => {
  const randomUUID = vi.fn()
  vi.stubGlobal('crypto', { randomUUID })
  fillInsecure()
  expect(crypto.randomUUID).toBe(randomUUID)
})
