/**
 * In-memory mock database for the prototype.
 * Seeded deterministically (faker uk locale, fixed seed) + hand-written rows from the artboards,
 * persisted to localStorage so changes survive reloads. resetDb() restores the seed.
 */
import { fakerUK as faker } from '@faker-js/faker'
import { addMinutes, subDays } from 'date-fns'

import { DEMO_NOW } from '@/lib/clock'
import type {
  Company,
  DashboardLayout,
  Order,
  OrderSource,
  OrderStatus,
  Role,
  SalesChannel,
  User,
} from '@/types'

import { ATTENTION, CATEGORY_PRODUCTS, READY_ORDERS, SELLER_COMPANIES, TOP_CATEGORIES } from './data/artboard'

const STORAGE_KEY = 'xprnt-mock-db'
const VERSION = 1
const SEED = 20261125

export interface MockCategory {
  id: string
  name: string
}

export interface MockProduct {
  id: string
  category_id: string
  name: string
}

export interface MockDb {
  version: number
  users: User[]
  /** Demo: the user that email/SMS/Google login signs in by default */
  currentUserId: string
  companies: Company[]
  categories: MockCategory[]
  products: MockProduct[]
  orders: Order[]
  dashboards: Record<string, DashboardLayout>
}

const ROLE_IDS: Record<Role, string> = {
  admin: 'r0000000-0000-4000-8000-000000000001',
  manager: 'r0000000-0000-4000-8000-000000000002',
  prepress: 'r0000000-0000-4000-8000-000000000003',
  postpress: 'r0000000-0000-4000-8000-000000000004',
}

function demoUser(
  id: string,
  role: Role,
  name: string,
  lastname: string,
  email: string,
  phone: string,
): User {
  return {
    id,
    email,
    name,
    middlename: null,
    lastname,
    phone1: phone,
    phone2: null,
    telegram: null,
    company_id: SELLER_COMPANIES[0].id,
    role_id: ROLE_IDS[role],
    team_id: null,
    role: { id: ROLE_IDS[role], role },
  }
}

export const DEMO_USERS: User[] = [
  demoUser('u0000000-0000-4000-8000-000000000001', 'admin', 'Олег', 'Литвин', 'o.lytvyn@xprnt.ua', '+380672145590'),
  demoUser('u0000000-0000-4000-8000-000000000002', 'manager', 'Ірина', 'Коваль', 'i.koval@xprnt.ua', '+380503318842'),
  demoUser('u0000000-0000-4000-8000-000000000003', 'prepress', 'Максим', 'Руденко', 'm.rudenko@xprnt.ua', '+380937720415'),
  demoUser('u0000000-0000-4000-8000-000000000004', 'postpress', 'Андрій', 'Савчук', 'a.savchuk@xprnt.ua', '+380661094377'),
]

const STATUS_WEIGHTS: Array<{ value: OrderStatus; weight: number }> = [
  { value: 'pending', weight: 10 },
  { value: 'paid', weight: 8 },
  { value: 'execution', weight: 8 },
  { value: 'printing', weight: 5 },
  { value: 'printed', weight: 4 },
  { value: 'postprint', weight: 4 },
  { value: 'done', weight: 6 },
  { value: 'waiting_delivery', weight: 3 },
  { value: 'shipped', weight: 5 },
  { value: 'successful', weight: 30 },
  { value: 'canceled', weight: 4 },
  { value: 'returned', weight: 1 },
]

const CHANNELS: Array<{ value: SalesChannel; weight: number }> = [
  { value: 'site', weight: 41 },
  { value: 'telegram', weight: 32 },
  { value: 'viber', weight: 17 },
  { value: 'email', weight: 10 },
]

function seed(): MockDb {
  faker.seed(SEED)

  const companies: Company[] = SELLER_COMPANIES.map((c) => ({
    ...c,
    itn_code: null,
    email: null,
    phone1: null,
    address1: 'м. Львів',
  }))

  const categories: MockCategory[] = TOP_CATEGORIES.map((c) => ({ id: faker.string.uuid(), name: c.name }))
  const products: MockProduct[] = categories.flatMap((c) =>
    (CATEGORY_PRODUCTS[c.name] ?? []).map((name) => ({ id: faker.string.uuid(), category_id: c.id, name })),
  )

  const clients = Array.from({ length: 40 }, () =>
    faker.datatype.boolean(0.55)
      ? `ТОВ «${faker.company.name().replace(/^(ТОВ|ПП|ФОП)\s*/u, '').replace(/["«»]/g, '')}»`
      : faker.person.fullName(),
  )

  const manager = DEMO_USERS[1]
  const orders: Order[] = []
  const handNumbers = new Set([...ATTENTION, ...READY_ORDERS].map((o) => o.order_number))

  // Generated history: ~3 months of orders before the demo "now".
  let w = 2340
  let o = 880
  for (let i = 0; i < 160; i++) {
    const source: OrderSource = faker.datatype.boolean(0.72) ? 'W' : 'O'
    const num = source === 'W' ? w++ : o++
    const number = `${source}-${String(num).padStart(4, '0')}`
    if (handNumbers.has(number)) continue
    const created = subDays(DEMO_NOW, Math.floor(((160 - i) / 160) * 90))
    const category = faker.helpers.arrayElement(products)
    orders.push(
      makeOrder({
        id: faker.string.uuid(),
        source,
        num,
        status: faker.helpers.weightedArrayElement(STATUS_WEIGHTS),
        total: faker.number.int({ min: 280, max: 18_000 }),
        customer: faker.helpers.arrayElement(clients),
        channel: source === 'O' ? 'offline' : faker.helpers.weightedArrayElement(CHANNELS),
        summary: `${category.name} · ${faker.helpers.arrayElement([100, 200, 500, 1000, 2000])} шт`,
        created: addMinutes(created, faker.number.int({ min: 9 * 60, max: 18 * 60 })),
        company_id: faker.helpers.weightedArrayElement([
          { value: companies[0].id, weight: 67 },
          { value: companies[1].id, weight: 25 },
          { value: companies[2].id, weight: 8 },
        ]),
        manager_id: source === 'O' ? manager.id : null,
      }),
    )
  }

  // Hand-written orders that the dashboard widgets reference.
  for (const a of ATTENTION) {
    const [source, n] = a.order_number.split('-') as [OrderSource, string]
    orders.push(
      makeOrder({
        id: a.order_id,
        source,
        num: Number(n),
        status: a.status,
        total: faker.number.int({ min: 900, max: 9000 }),
        customer: a.customer_name,
        channel: source === 'O' ? 'offline' : 'site',
        summary: '',
        created: subDays(DEMO_NOW, 5),
        company_id: companies[0].id,
        manager_id: manager.id,
      }),
    )
  }
  for (const r of READY_ORDERS) {
    const [source, n] = r.order_number.split('-') as [OrderSource, string]
    orders.push(
      makeOrder({
        id: r.order_id,
        source,
        num: Number(n),
        status: 'done',
        total: faker.number.int({ min: 600, max: 6000 }),
        customer: r.customer_name,
        channel: source === 'O' ? 'offline' : 'telegram',
        summary: r.summary,
        created: subDays(DEMO_NOW, 3),
        company_id: companies[0].id,
        manager_id: manager.id,
      }),
    )
  }
  orders.sort((a, b) => b.created_at.localeCompare(a.created_at))

  return {
    version: VERSION,
    users: DEMO_USERS,
    currentUserId: DEMO_USERS[0].id,
    companies,
    categories,
    products,
    orders,
    dashboards: {},
  }
}

function makeOrder(p: {
  id: string
  source: OrderSource
  num: number
  status: OrderStatus
  total: number
  customer: string
  channel: SalesChannel
  summary: string
  created: Date
  company_id: string
  manager_id: string | null
}): Order {
  return {
    id: p.id,
    order_number_id: p.num,
    source: p.source,
    customer_id: faker.string.uuid(),
    company_id: p.company_id,
    seller_id: p.company_id,
    status: p.status,
    total_price: p.total.toFixed(2),
    currency: 'UAH',
    cart_id: faker.string.uuid(),
    super_order_id: null,
    payment_id: null,
    delivery_id: null,
    manager_id: p.manager_id,
    finish_at: addMinutes(p.created, 3 * 24 * 60).toISOString(),
    done_at: null,
    created_at: p.created.toISOString(),
    customer_name: p.customer,
    channel: p.channel,
    summary: p.summary,
  }
}

function load(): MockDb {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as MockDb
      if (parsed.version === VERSION) return parsed
    }
  } catch {
    // corrupted storage → reseed
  }
  const fresh = seed()
  localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh))
  return fresh
}

export let db: MockDb = load()

export function saveDb() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
}

export function resetDb() {
  db = seed()
  saveDb()
}

export function findUser(id: string): User | undefined {
  return db.users.find((u) => u.id === id)
}

export function userByRole(role: Role): User {
  return db.users.find((u) => u.role.role === role) ?? db.users[0]
}
