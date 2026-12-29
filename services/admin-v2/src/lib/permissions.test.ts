import { readFileSync } from 'node:fs'

import { afterEach, describe, expect, it } from 'vitest'

import { widgetAllowed, WIDGET_ORDER, WIDGETS } from '@/features/dashboard/widgetRegistry'

import { applyRights, canAccessPath, CAPABILITIES, DEFAULT_ACCESS, NAV_ACCESS, NAV_ITEMS } from './permissions'

// the matrix the server checks with; not an import, because the image of admin-v2 is built without order-service
const server = JSON.parse(readFileSync('../order-service/src/rights_default.json', 'utf8')) as { sections: Record<string, string[]>; others: Record<string, string[]>; keys: string[] }

afterEach(() => applyRights(null))

describe('rights', () => {
  it('the defaults are the same on the server', () => {
    for (const role of ['manager', 'prepress', 'postpress'] as const) {
      expect(server.sections[role]).toEqual(DEFAULT_ACCESS[role].filter((k) => k !== 'help'))
      const widgets = WIDGET_ORDER.filter((id) => id !== 'schedule_week' && WIDGETS[id].allowed(role)).map((id) => `w:${id}`)
      expect(server.others[role].filter((k) => k.startsWith('w:'))).toEqual(widgets)
      expect(server.others[role].includes('fin:prices')).toBe(CAPABILITIES[role].canSeePrices)
    }
    expect(server.keys).toEqual(expect.arrayContaining([...NAV_ITEMS.map((i) => i.key).filter((k) => k !== 'help'), ...WIDGET_ORDER.filter((id) => id !== 'schedule_week').map((id) => `w:${id}`)]))
  })
  it('the changes of the admin work for the role of the person and leave with them', () => {
    applyRights({ role: { role: 'manager' }, rights: { companies: true, cash: false, 'fin:prices': false, 'w:schedule': true } })
    expect(canAccessPath('manager', '/system/companies/new')).toBe(true)
    expect(canAccessPath('manager', '/cash')).toBe(false)
    expect(CAPABILITIES.manager.canSeePrices).toBe(false)
    expect([widgetAllowed('schedule_week', 'manager'), widgetAllowed('finance', 'manager')]).toEqual([true, false])
    applyRights({ role: { role: 'manager' }, rights: {} })
    expect(NAV_ACCESS).toEqual(DEFAULT_ACCESS)
    applyRights({ role: { role: 'admin' }, rights: { orders: false } })
    expect(NAV_ACCESS).toEqual(DEFAULT_ACCESS)
  })
})
