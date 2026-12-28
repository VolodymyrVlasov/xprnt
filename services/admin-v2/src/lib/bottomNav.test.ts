import { describe, expect, it } from 'vitest'

import { bottomNavFor, NAV_ACCESS } from './permissions'

describe('bottomNavFor', () => {
  it.each(Object.keys(NAV_ACCESS) as Array<keyof typeof NAV_ACCESS>)('%s: one to four sections, all open to the role', (role) => {
    const keys = bottomNavFor(role).map((i) => i.key)
    expect(keys.length).toBeGreaterThan(0)
    expect(keys.length).toBeLessThanOrEqual(4)
    expect(keys.every((k) => NAV_ACCESS[role].includes(k))).toBe(true)
  })
  it('the admin gets the four main sections', () => expect(bottomNavFor('admin').map((i) => i.key)).toEqual(['dashboard', 'orders', 'chats', 'cash']))
})
