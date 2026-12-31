/** Prototype only (Profile → Демо → «Друга філія»): «Оболонь» with its people. Everything here is invented. */
import type { Branch } from '@/features/branches/types'

import { registerKey } from '@/features/money/model'

import { EMPLOYEE_ID, seedEmployees } from './data/employees'
import { db, demoUser, saveDb } from './db'
import { equipmentState } from './equipmentStore'
import { orderItemsOf } from './handlers/orderDoc'
import { missingAt, planItemsOf } from './production'

export const DEMO_BRANCH_ID = 'obolon'
export const DEMO_MANAGER_ID = 'u0000000-0000-4000-8000-000000000011'
export const DEMO_PRINTER_ID = 'u0000000-0000-4000-8000-000000000012'
const PEOPLE = [DEMO_MANAGER_ID, DEMO_PRINTER_ID]

/** the same models as in the first branch, without the plotter and the textile printers */
const MACHINES = ['eq-4065', 'eq-tm350', 'eq-creaser', 'eq-laminator', 'eq-roller']
const twinId = (id: string) => `${id}-2`
function addMachines() {
  for (const m of equipmentState.items.filter((x) => MACHINES.includes(x.id) && !equipmentState.items.some((y) => y.id === twinId(x.id)))) equipmentState.items.push({ ...structuredClone(m), id: twinId(m.id), branchId: DEMO_BRANCH_ID })
}

export const hasDemoBranch = () => db.branches.some((b) => b.id === DEMO_BRANCH_ID)

export function addDemoBranch() {
  if (hasDemoBranch()) return
  const main = db.branches[0]
  const branch: Branch = { ...structuredClone(main), id: DEMO_BRANCH_ID, name: 'Оболонь', address: '', phone: '', messengerPhone: '', shelf: '', pickup: true, workshop: true, transferHours: 2 }
  db.branches.push(branch)
  const [manager, printer] = ['manager', 'prepress'].map((role) => seedEmployees().find((e) => e.role === role)!)
  const own = { branchId: DEMO_BRANCH_ID, phone: '' }
  db.employees.push(
    { ...manager, ...own, id: DEMO_MANAGER_ID, name: 'Олена', lastname: 'Ковальчук', title: 'Менеджер', email: 'demo.manager@xprnt.ua' },
    { ...printer, ...own, id: DEMO_PRINTER_ID, name: 'Назар', lastname: 'Дяченко', title: 'Друкар', email: 'demo.printer@xprnt.ua' },
  )
  db.users.push(demoUser(DEMO_MANAGER_ID, 'manager', 'Олена', 'Ковальчук', 'demo.manager@xprnt.ua', ''))
  for (const e of db.employees) if ([EMPLOYEE_ID.diana, EMPLOYEE_ID.pavlo, EMPLOYEE_ID.volodymyr].includes(e.id)) e.extraBranchIds = [DEMO_BRANCH_ID]
  addMachines()
  for (const [key, norm] of Object.entries(db.workNorms)) {
    const [machine, option] = key.replace('eq:', '').split('/')
    const people = { ...norm.people, [DEMO_PRINTER_ID]: 'main' as const }
    if (key.startsWith('eq:') && MACHINES.includes(machine)) db.workNorms[`eq:${twinId(machine)}/${option}`] = { ...norm, people }
    else if (!key.startsWith('eq:')) norm.people = people
  }
  db.planSettings[DEMO_BRANCH_ID] = structuredClone(db.planSettings[main.id])
  const [first, second] = db.ownCompanies.filter((c) => c.retail)
  for (const [c, name] of [[first, 'Каса №3'], [second, 'Каса №4']] as const) if (c) db.money.settings.registers[registerKey({ companyId: c.id, branchId: branch.id })] = { state: 'on', keyEnd: 'demo', name, test: true, account: null, from: null, error: null }
  // every fourth order is handed over there, half of them it makes itself, if it has the machines
  const issued = new Set(db.money.receipts.map((r) => r.orderId))
  // an order with a receipt stays: the money is in the drawer of its branch
  db.orders.filter((o) => !issued.has(o.id)).forEach((o, i) => {
    if (i % 4 !== 2) return
    o.branch_id = DEMO_BRANCH_ID
    if (o.manager_id === EMPLOYEE_ID.iryna) Object.assign(o, { manager_id: DEMO_MANAGER_ID, manager_name: 'Олена Ковальчук' })
    if (i % 8 === 2 && !missingAt(DEMO_BRANCH_ID, planItemsOf(orderItemsOf(o.number))).length) o.production_branch_id = DEMO_BRANCH_ID
    if (o.delivery.type === 'pickup') o.delivery.point = branch.name
  })
  db.workLog = undefined
  saveDb()
}
// machines live in the memory until the page is reloaded, the branch — in the browser
if (hasDemoBranch()) addMachines()

export function removeDemoBranch() {
  const demo = db.branches.find((b) => b.id === DEMO_BRANCH_ID)
  if (!demo) return
  db.branches = db.branches.filter((b) => b !== demo)
  const main = db.branches[0]
  const cards = db.employees.filter((e) => PEOPLE.includes(e.id)).map((e) => e.contactId)
  db.contacts = db.contacts.filter((c) => !cards.includes(c.id))
  db.employees = db.employees.filter((e) => !PEOPLE.includes(e.id))
  db.users = db.users.filter((u) => !PEOPLE.includes(u.id))
  equipmentState.items = equipmentState.items.filter((m) => m.branchId !== DEMO_BRANCH_ID)
  for (const [key, norm] of Object.entries(db.workNorms)) {
    if (MACHINES.some((m) => key.startsWith(`eq:${twinId(m)}/`))) delete db.workNorms[key]
    else delete norm.people[DEMO_PRINTER_ID]
  }
  delete db.planSettings[DEMO_BRANCH_ID]
  for (const days of Object.values(db.shifts)) for (const [d, h] of Object.entries(days)) if (h?.branchId === DEMO_BRANCH_ID) delete days[d]
  db.workLog = undefined
  for (const e of db.employees) {
    e.extraBranchIds = e.extraBranchIds.filter((id) => id !== DEMO_BRANCH_ID)
    if (e.branchId === DEMO_BRANCH_ID) e.branchId = main.id
  }
  // its money joins the registers of the first branch
  const { receipts, shifts, settings } = db.money
  for (const key of Object.keys(settings.registers)) if (key.endsWith(`:${DEMO_BRANCH_ID}`)) delete settings.registers[key]
  for (const s of shifts.filter((x) => x.branchId === DEMO_BRANCH_ID)) {
    const same = shifts.filter((x) => x.companyId === s.companyId && x.branchId === main.id)
    const open = s.closed ? undefined : same.find((x) => !x.closed)
    if (open) {
      for (const r of receipts) if (r.shiftId === s.id) r.shiftId = open.id
      shifts.splice(shifts.indexOf(s), 1)
    } else Object.assign(s, { branchId: main.id, number: Math.max(0, ...same.map((x) => x.number)) + 1 })
  }
  for (const r of receipts) if (r.branchId === DEMO_BRANCH_ID) r.branchId = main.id
  for (const o of db.orders) {
    if (o.branch_id === DEMO_BRANCH_ID) o.branch_id = main.id
    if (o.manager_id === DEMO_MANAGER_ID) Object.assign(o, { manager_id: EMPLOYEE_ID.iryna, manager_name: 'Ірина Кардаш' })
    if (o.production_branch_id === DEMO_BRANCH_ID) o.production_branch_id = main.id
    if (o.delivery.type === 'pickup' && o.delivery.point === demo.name) o.delivery.point = main.name
  }
  saveDb()
}
