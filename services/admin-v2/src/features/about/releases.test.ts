import { describe, expect, it } from 'vitest'

import { CHANGE_LABEL, RELEASES } from './releases'

const num = (v: string) => v.split('.').map(Number)
const newer = (a: string, b: string) => {
  const [x, y] = [num(a), num(b)]
  const i = x.findIndex((n, k) => n !== y[k])
  return i >= 0 && x[i] > y[i]
}

// the release workflow tags the first version of this file, so a slip here becomes a wrong tag
describe('releases.json', () => {
  it.each(RELEASES)('$version is complete', (r) => {
    expect(r.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(r.changes.length).toBeGreaterThan(0)
    expect(r.changes.every((c) => c.type in CHANGE_LABEL && c.text.trim())).toBe(true)
  })
  it('the newest version comes first', () => expect(RELEASES.slice(1).every((r, i) => newer(RELEASES[i].version, r.version))).toBe(true))
})
