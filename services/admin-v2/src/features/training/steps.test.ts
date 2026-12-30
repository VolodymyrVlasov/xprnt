import { expect, it } from 'vitest'

import { canAccessPath } from '@/lib/permissions'
import type { Role } from '@/types'

import { ROUTES, SECTIONS, sectionFor } from './steps'

it('a route leads only where its role may go', () => {
  for (const [role, route] of Object.entries(ROUTES))
    for (const k of route.sections) for (const s of SECTIONS[k]) expect(canAccessPath(role as Role, s.path!), `${role}: ${s.path}`).toBe(true)
})

it('the open page finds its steps', () => {
  expect(sectionFor('/orders')).toBe('orders')
  expect(sectionFor('/orders/new')).toBe('order-new')
  expect(sectionFor('/orders/O-0001')).toBe('order-detail')
  expect(sectionFor('/system/modules/kasa')).toBe('modules')
  expect(sectionFor('/analytics/finance')).toBeNull()
})
