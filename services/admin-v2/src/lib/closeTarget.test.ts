import { describe, expect, it } from 'vitest'

import { closeTarget } from './closeTarget'

describe('closeTarget', () => {
  it.each([
    ['/orders/W-0012', '/orders'],
    ['/orders/new', '/orders'],
    ['/orders/baf/7', '/orders'],
    ['/orders/W-0012/history', '/orders/W-0012'],
    ['/catalog/nomenclature/new', '/catalog/nomenclature'],
    ['/catalog/constructor/garments/3', '/catalog/constructor/garments'],
    ['/catalog/constructor/12', '/catalog/constructor'],
    ['/workshop/equipment/new', '/workshop/equipment'],
    ['/stock/receipts/new', '/stock'],
    ['/clients/companies/5', '/clients'],
    ['/clients/contracts/5/text', '/clients/contracts/5'],
    ['/analytics/finance/distribution/new', '/analytics/finance/distribution'],
    ['/system/employees/4', '/system/employees'],
  ])('a document %s closes to %s', (from, to) => expect(closeTarget(from)).toBe(to))

  it.each(['/orders', '/catalog/constructor/garments', '/cash/receipts', '/bank/accounts', '/clients/contracts', '/system/settings', '/profile'])('%s closes to the dashboard', (from) => expect(closeTarget(from)).toBe('/dashboard'))

  it('the dashboard has no «Закрити»', () => expect(closeTarget('/dashboard')).toBeNull())
})
