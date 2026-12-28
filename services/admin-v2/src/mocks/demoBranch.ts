/** Prototype only (Profile → Демо → «Друга філія»): «Оболонь» with its people. Everything here is invented. */
import type { Branch } from '@/features/branches/types'

import { EMPLOYEE_ID, seedEmployees } from './data/employees'
import { db, demoUser, saveDb } from './db'

export const DEMO_BRANCH_ID = 'obolon'
export const DEMO_MANAGER_ID = 'u0000000-0000-4000-8000-000000000011'
export const DEMO_PRINTER_ID = 'u0000000-0000-4000-8000-000000000012'
const PEOPLE = [DEMO_MANAGER_ID, DEMO_PRINTER_ID]

export const hasDemoBranch = () => db.branches.some((b) => b.id === DEMO_BRANCH_ID)

export function addDemoBranch() {
  if (hasDemoBranch()) return
  const main = db.branches[0]
  const branch: Branch = { ...structuredClone(main), id: DEMO_BRANCH_ID, name: 'Оболонь', address: '', phone: '', messengerPhone: '', shelf: '', pickup: true, workshop: true }
  db.branches.push(branch)
  const [manager, printer] = ['manager', 'prepress'].map((role) => seedEmployees().find((e) => e.role === role)!)
  const own = { branchId: DEMO_BRANCH_ID, phone: '' }
  db.employees.push(
    { ...manager, ...own, id: DEMO_MANAGER_ID, name: 'Олена', lastname: 'Ковальчук', title: 'Менеджер', email: 'demo.manager@xprnt.ua' },
    { ...printer, ...own, id: DEMO_PRINTER_ID, name: 'Назар', lastname: 'Дяченко', title: 'Друкар', email: 'demo.printer@xprnt.ua' },
  )
  db.users.push(demoUser(DEMO_MANAGER_ID, 'manager', 'Олена', 'Ковальчук', 'demo.manager@xprnt.ua', ''))
  for (const e of db.employees) if ([EMPLOYEE_ID.diana, EMPLOYEE_ID.pavlo, EMPLOYEE_ID.volodymyr].includes(e.id)) e.extraBranchIds = [DEMO_BRANCH_ID]
  // every fourth order is handed over there, half of them it makes itself
  db.orders.forEach((o, i) => {
    if (i % 4 !== 2) return
    o.branch_id = DEMO_BRANCH_ID
    if (i % 8 === 2) o.production_branch_id = DEMO_BRANCH_ID
    if (o.delivery.type === 'pickup') o.delivery.point = branch.name
  })
  saveDb()
}

export function removeDemoBranch() {
  const demo = db.branches.find((b) => b.id === DEMO_BRANCH_ID)
  if (!demo) return
  db.branches = db.branches.filter((b) => b !== demo)
  const main = db.branches[0]
  db.employees = db.employees.filter((e) => !PEOPLE.includes(e.id))
  db.users = db.users.filter((u) => !PEOPLE.includes(u.id))
  for (const e of db.employees) {
    e.extraBranchIds = e.extraBranchIds.filter((id) => id !== DEMO_BRANCH_ID)
    if (e.branchId === DEMO_BRANCH_ID) e.branchId = main.id
  }
  for (const o of db.orders) {
    if (o.branch_id === DEMO_BRANCH_ID) o.branch_id = main.id
    if (o.production_branch_id === DEMO_BRANCH_ID) o.production_branch_id = main.id
    if (o.delivery.type === 'pickup' && o.delivery.point === demo.name) o.delivery.point = main.name
  }
  saveDb()
}
