/**
 * In-memory mock database for the prototype.
 * Seeded deterministically (faker uk locale, fixed seed) + hand-written rows from the artboards,
 * persisted to localStorage so changes survive reloads. resetDb() restores the seed.
 */
import { fakerUK as faker } from '@faker-js/faker'
import { addMinutes, subDays } from 'date-fns'

import { DEMO_NOW } from '@/lib/clock'
import type { HistoryEvent } from '@/components/shared/HistorySheet'
import type { ClientKind, ClientTab, Company as ClientCo, CompanyMember, Contact } from '@/types/clients'
import type { AppNotification } from '@/types/notifications'
import type { ProductPricing } from '@/types/pricing'
import type { PurgeLogEntry, TrashItem } from '@/types/purge'
import type { DocItem, OrderComment, OrderEvent } from '@/types/orderDoc'
import type { ClientCompany, DashboardLayout, DeliveryType, Order, OrderDelivery, OrderSource, OrderStatus, OrderTab, PaymentMethod, PaymentStatus, Role, SalesChannel, TableSettings, User } from '@/types'

import { ATTENTION, CATEGORY_PRODUCTS, READY_ORDERS, SELLER_COMPANIES, TOP_CATEGORIES } from './data/artboard'
import type { BafOrder } from '@/features/baf/types'
import type { Product as ConstructorProduct, ProductEvent } from '@/features/constructor/types'
import type { GarmentTemplate } from '@/features/garments/types'
import type { Employee, PlanSettings, PlanTask, ShiftMap, TaskMove, TaskPin, WorkSchedule } from '@/features/production/types'
import type { SuperOrder } from '@/features/merged/types'
import type { MoneyData } from '@/features/money/types'
import type { IssuedForm } from '@/features/print-forms/types'
import type { DeliverySettings } from '@/features/shipments/types'
import type { Branch } from '@/features/branches/types'
import type { OrderSend } from '@/features/settings/types'
import type { OwnCompany } from '@/features/companies/types'

import { buildClientModel } from './data/clients'
import { seedContracts } from './data/contracts'
import { SEED_BRANCHES, seedOwnCompanies } from './data/companies'
import { EMPLOYEE_ID, type OpNorm, PLAN_SETTINGS, SCHEDULES, seedEmployees, seedNorms, seedShifts } from './data/employees'
import { seedGarments } from './data/garments'
import { seedSuperOrders } from './data/merged'
import { seedMoney } from './data/money'
import { baseTech } from './data/prepress'
import { seedConstructorProducts } from './data/products'
import { NP_CITIES, SEED_CLIENTS, SEED_ORDERS, type SeedClient } from './data/journal'
import type { ContractBook } from './contractStore'
import type { QueuedMessage } from './outbox'
import type { PrepressData } from './prepressStore'
import { seedDelivery, type StoredShipment } from './shipmentStore'

const STORAGE_KEY = 'xprnt-mock-db'
const VERSION = 49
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
  /** legal entities of the print shop — /own-companies */
  ownCompanies: OwnCompany[]
  /** /branches */
  branches: Branch[]
  categories: MockCategory[]
  products: MockProduct[]
  orders: Order[]
  staff: MockStaff[]
  clients: ClientCompany[]
  /** order id → items (orders created in the prototype) */
  items: Record<string, MockItem[]>
  comments: MockComment[]
  /** «Надіслати клієнту»: when, by whom and what state of the order was sent */
  orderSends?: Record<string, Array<OrderSend & { state: string }>>
  /** automatic messages that have not gone yet */
  outbox: QueuedMessage[]
  history: MockEvent[]
  dashboards: Record<string, DashboardLayout>
  /** user id → journal table settings */
  tableSettings: Record<string, TableSettings>
  /** per user; missing = DEFAULT_ORDER_TABS */
  orderTabs: Record<string, OrderTab[]>
  /** clients model (specs/15-clients): contacts · client companies · memberships */
  contacts: Contact[]
  clientCompanies: ClientCo[]
  members: CompanyMember[]
  /** cards of employees and suppliers that are not clients */
  notClients: string[]
  /** the card of a supplier of the dictionary */
  supplierCards: Record<string, { kind: ClientKind; clientId: string }>
  /** saved filter tabs of the clients journal, per user */
  clientTabs?: Record<string, ClientTab[]>
  /** «Хронологія змін» by the id of a contact or a company, the newest first */
  clientEvents?: Record<string, HistoryEvent[]>
  /** per user (seeded on first read) */
  notifications: Record<string, AppNotification[]>
  /** Видалення обʼєктів: trash (30 days) and the audit log */
  trash: TrashItem[]
  purgeLog: PurgeLogEntry[]
  /** price sheets of the demo product (Price) — created on first read */
  pricing?: ProductPricing
  /** access matrix overrides «section:role» → on (Permissions) */
  permissions?: Record<string, boolean>
  /** product constructor (specs/16-cnst.md) — /products */
  cnstProducts: ConstructorProduct[]
  /** «Хронологія змін» by product; absent until its first change, see productHistory */
  cnstHistory?: Record<string, ProductEvent[]>
  /** measurements of the shirts (specs/28-garments.md) — /garment-templates */
  garmentTemplates: GarmentTemplate[]
  /** people of the workshop, their time and the norms (specs/31-employees.md, 08-rsch.md) */
  employees: Employee[]
  schedules: WorkSchedule[]
  /** shifts set by hand or by the distribution: employee → day */
  shifts: ShiftMap
  workNorms: Record<string, OpNorm>
  /** by branches */
  planSettings: Record<string, PlanSettings>
  workPins: Record<string, TaskPin & { moved?: TaskMove }>
  /** started and finished operations; seeded on first read */
  workLog?: PlanTask[]
  /** orders of one payer collected for one invoice (specs/29-merged-orders.md) — /super-orders */
  superOrders: SuperOrder[]
  superOrderNo: number
  /** payments, receipts, shifts and statements (specs/33-cash-bank.md) */
  money: MoneyData
  /** ТТН by order id, and the settings of Nova Poshta (specs/36-shipments.md) */
  shipments: Record<string, StoredShipment>
  delivery: DeliverySettings
  /** orders imported from BAF (specs/39-baf-import.md) — /baf/orders */
  bafOrders: BafOrder[]
  /** printed forms with their numbers (specs/34-print-forms.md) */
  printForms: IssuedForm[]
  /** contracts with clients and the public offer (specs/43-contracts-offer.md) */
  contractBook: ContractBook
  /** results of preflight and imposition over the seed (specs/41-prepress.md) */
  prepress: PrepressData
}

const ROLE_IDS: Record<Role, string> = {
  admin: 'r0000000-0000-4000-8000-000000000001',
  manager: 'r0000000-0000-4000-8000-000000000002',
  prepress: 'r0000000-0000-4000-8000-000000000003',
  postpress: 'r0000000-0000-4000-8000-000000000004',
}

export function demoUser(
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

/** demo logins, one per role (the login page switches between them) */
export const DEMO_USERS: User[] = (['volodymyr', 'iryna', 'sasha', 'diana'] as const).map((key) => {
  const e = seedEmployees().find((x) => x.id === EMPLOYEE_ID[key])!
  return demoUser(e.id, e.role, e.name, e.lastname, e.email, e.phone)
})

export interface MockStaff {
  id: string
  name: string
  role: 'manager' | 'exec'
  title: string
}

export type MockComment = OrderComment

/** stored history events of the order document (synthesized past events are added on read) */
export type MockEvent = OrderEvent & { order_id: string }

/** Order line of the document (full OrderItem as the calculator produces it + executor «ready»). */
export type MockItem = DocItem

const UA_INITIALS = [...'АБВГДЄЗІКЛМНОПРСТФЮЯ']

const RECEIVED_TARGET = 186 // «Замовлення 186» on Orders-Table

const STATUS_BY_AGE: Array<{ maxDays: number; weights: Array<{ value: OrderStatus; weight: number }> }> = [
  {
    maxDays: 3,
    weights: [
      { value: 'calculation', weight: 3 },
      { value: 'pending', weight: 6 },
      { value: 'paid', weight: 5 },
      { value: 'execution', weight: 7 },
      { value: 'printing', weight: 4 },
      { value: 'printed', weight: 3 },
      { value: 'postprint', weight: 2 },
      { value: 'done', weight: 2 },
    ],
  },
  {
    maxDays: 10,
    weights: [
      { value: 'remind', weight: 2 },
      { value: 'pending', weight: 2 },
      { value: 'done', weight: 4 },
      { value: 'waiting_delivery', weight: 4 },
      { value: 'shipped', weight: 6 },
      { value: 'successful', weight: 12 },
      { value: 'canceled', weight: 2 },
    ],
  },
  {
    maxDays: 999,
    weights: [
      { value: 'successful', weight: 30 },
      { value: 'shipped', weight: 2 },
      { value: 'canceled', weight: 2 },
      { value: 'returned', weight: 1 },
    ],
  },
]

const CHANNELS: Array<{ value: SalesChannel; weight: number }> = [
  { value: 'site', weight: 41 },
  { value: 'telegram', weight: 32 },
  { value: 'viber', weight: 17 },
  { value: 'email', weight: 10 },
]

const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'card', 'liqpay', 'monopay', 'bank']

function paymentFor(status: OrderStatus): PaymentStatus {
  if (['calculation', 'remind', 'pending'].includes(status)) return faker.datatype.boolean(0.08) ? 'failed' : 'pending'
  if (status === 'returned') return 'refunded'
  if (status === 'canceled') return faker.datatype.boolean(0.5) ? 'refunded' : 'pending'
  return 'paid'
}

function ttn() {
  return `2045${faker.string.numeric(10)}`
}

export function makeClient(c: SeedClient): ClientCompany {
  return {
    id: faker.string.uuid(),
    kind: c.kind,
    name: c.name,
    edrpou: c.edrpou ?? (c.kind === 'company' ? faker.string.numeric(8) : null),
    iban: c.iban ?? (c.kind === 'company' ? `UA${faker.string.numeric(2)} ${faker.string.numeric(4)} ${faker.string.numeric(4)} ${faker.string.numeric(4)} ${faker.string.numeric(4)} ${faker.string.numeric(4)} ${faker.string.numeric(4)} ${faker.string.numeric(1)}` : null),
    address: c.address ?? `${faker.helpers.arrayElement(NP_CITIES)}, ${faker.location.street()}, ${faker.number.int({ min: 1, max: 120 })}`,
    vat: c.vat ?? (c.kind === 'company' ? faker.helpers.arrayElement(['Платник ПДВ', 'Неплатник ПДВ']) : '—'),
    contract: c.contract ?? null,
    since: c.since ?? `${String(faker.number.int({ min: 1, max: 12 })).padStart(2, '0')}.${faker.helpers.arrayElement([2023, 2024, 2025])}`,
    orders_count: 0,
    orders_sum: 0,
    contacts: [
      { id: faker.string.uuid(), name: c.contact, phone: c.phone ?? `+3806${faker.string.numeric(8)}`, email: c.email ?? null, messengers: c.messengers ?? [] },
      ...(c.extraContacts ?? []).map((x) => ({ id: faker.string.uuid(), name: x.name, phone: x.phone ?? null, email: x.email ?? null, messengers: [] })),
    ],
  }
}

function seed(): MockDb {
  faker.seed(SEED)

  const companies = SELLER_COMPANIES

  const categories: MockCategory[] = TOP_CATEGORIES.map((c) => ({ id: faker.string.uuid(), name: c.name }))
  const products: MockProduct[] = categories.flatMap((c) =>
    (CATEGORY_PRODUCTS[c.name] ?? []).map((name) => ({ id: faker.string.uuid(), category_id: c.id, name })),
  )

  // ---- staff: Система → Працівники ----
  const staff: MockStaff[] = seedEmployees().map((e) => ({ id: e.id, name: `${e.name} ${e.lastname}`, role: e.role === 'manager' ? 'manager' : 'exec', title: e.title }))
  const byName = (n: string) => staff.find((s) => s.name === n)
  const managers = staff.filter((s) => s.role === 'manager')
  const execs = staff.filter((s) => s.id === EMPLOYEE_ID.sasha || s.id === EMPLOYEE_ID.diana)

  // ---- clients: artboard companies + generated ----
  const generatedClients: SeedClient[] = Array.from({ length: 45 }, () => {
    const person = faker.datatype.boolean(0.3)
    const contact = faker.person.fullName()
    return {
      kind: person ? 'person' : 'company',
      name: person
        ? contact
        : faker.helpers.arrayElement([
            `ТОВ «${faker.company.name().replace(/^(ТОВ|ПП|ФОП)\s*/u, '').replace(/["«»]/g, '')}»`,
            `ФОП ${faker.person.lastName()} ${faker.helpers.arrayElement(UA_INITIALS)}. ${faker.helpers.arrayElement(UA_INITIALS)}.`,
          ]),
      contact: person ? 'приватна особа' : contact,
      email: faker.datatype.boolean(0.5) ? faker.internet.email().toLowerCase() : undefined,
      vchasno: !person && faker.datatype.boolean(0.2),
    } as SeedClient
  })
  const seedClients = [...SEED_CLIENTS, ...generatedClients]
  const clients: ClientCompany[] = seedClients.map(makeClient)
  const vchasno = new Set(seedClients.filter((c) => c.vchasno).map((c) => c.name))
  const clientByName = (n: string) => clients.find((c) => c.name === n)!

  const orders: Order[] = []

  // the ТОВ takes only transfers: its other orders go to the ФОП Власов
  const sellerFor = (method: PaymentMethod | null, id: string) => (method && method !== 'bank' && id === companies[0].id ? companies[1].id : id)

  const push = (p: {
    number: string
    created: Date
    client: ClientCompany
    total: number
    status: OrderStatus
    payment: PaymentStatus
    method: PaymentMethod | null
    delivery: OrderDelivery
    deadline: Date
    deadlineTime: boolean
    channel: SalesChannel
    manager: MockStaff | null
    executors: MockStaff[]
    summary: string
    preflight?: string
  }) => {
    const [source, n] = p.number.split('-') as [OrderSource, string]
    const id = ATTENTION.find((a) => a.order_number === p.number)?.order_id ?? READY_ORDERS.find((r) => r.order_number === p.number)?.order_id ?? faker.string.uuid()
    orders.push({
      id,
      order_number_id: Number(n),
      source,
      number: p.number,
      customer_id: p.client.id,
      company_id: sellerFor(p.method, faker.helpers.weightedArrayElement([
        { value: companies[0].id, weight: 67 },
        { value: companies[1].id, weight: 25 },
        { value: companies[2].id, weight: 8 },
      ])),
      seller_id: companies[0].id,
      status: p.status,
      total_price: p.total.toFixed(2),
      currency: 'UAH',
      cart_id: faker.string.uuid(),
      super_order_id: null,
      payment_id: null,
      delivery_id: null,
      manager_id: p.manager?.id ?? null,
      branch_id: SEED_BRANCHES[0].id,
      production_branch_id: SEED_BRANCHES[0].id,
      manager_name: p.manager?.name ?? null,
      finish_at: p.deadline.toISOString(),
      deadline_has_time: p.deadlineTime,
      done_at: p.status === 'successful' ? p.deadline.toISOString() : null,
      created_at: p.created.toISOString(),
      customer_name: p.client.name,
      contact_name: p.client.contacts[0].name,
      channel: p.channel,
      summary: p.summary,
      payment_status: p.payment,
      payment_method: p.method,
      delivery: p.delivery,
      executor_ids: p.executors.map((e) => e.id),
      executor_names: p.executors.map((e) => e.name),
      vchasno: vchasno.has(p.client.name),
      is_reprint: false,
      is_urgent: false,
      preflight_warning: p.preflight ?? null,
    })
  }

  // Hand-written artboard rows
  const local = (s: string) => {
    const [d, t] = s.split('T')
    const [y, m, dd] = d.split('-').map(Number)
    const [hh, mm] = (t ?? '18:00').split(':').map(Number)
    return new Date(y, m - 1, dd, hh, mm)
  }
  for (const o of SEED_ORDERS) {
    push({
      number: o.number,
      created: local(o.created),
      client: clientByName(o.client),
      total: o.total,
      status: o.status,
      payment: o.payment,
      method: o.method ?? null,
      delivery: { type: o.delivery.type, ttn: o.delivery.ttn ?? null, city: o.delivery.city ?? null, point: o.delivery.point ?? null },
      deadline: local(o.deadline),
      deadlineTime: Boolean(o.deadlineTime),
      channel: o.channel,
      manager: o.manager ? (byName(o.manager) ?? null) : null,
      executors: (o.executors ?? []).map((e) => byName(e)!).filter(Boolean),
      summary: o.summary,
      preflight: o.preflight,
    })
  }

  // Generated history: accepted orders, mostly November, then September–October.
  const handNumbers = new Set(SEED_ORDERS.map((o) => o.number))
  const received = SEED_ORDERS.filter((o) => o.manager).length
  const count = RECEIVED_TARGET - received
  const times: Date[] = Array.from({ length: count }, (_, i) => {
    const daysAgo = i < count * 0.75 ? faker.number.int({ min: 2, max: 24 }) : faker.number.int({ min: 25, max: 85 })
    const d = subDays(DEMO_NOW, daysAgo)
    d.setHours(faker.number.int({ min: 8, max: 19 }), faker.number.int({ min: 0, max: 59 }), 0, 0)
    // keep generated history older than the artboard rows (first page reads like Orders-Table)
    const cap = DEMO_NOW.getTime() - (2 * 24 * 60 + 140) * 60_000
    return d.getTime() > cap ? new Date(cap - faker.number.int({ min: 10, max: 600 }) * 60_000) : d
  }).sort((a, b) => a.getTime() - b.getTime())

  let w = 2300
  let o = 840
  const nextNumber = (src: OrderSource) => {
    for (;;) {
      const num = src === 'W' ? w++ : o++
      const n = `${src}-${String(num).padStart(4, '0')}`
      if (!handNumbers.has(n)) return n
    }
  }
  const summaries = products.map((p) => p.name)
  const generatedClientsList = clients.slice(SEED_CLIENTS.length)
  let urgentLeft = 2
  let overdueLeft = 3

  for (const created of times) {
    const source: OrderSource = faker.datatype.boolean(0.7) ? 'W' : 'O'
    const ageDays = (DEMO_NOW.getTime() - created.getTime()) / 86_400_000
    let status = faker.helpers.weightedArrayElement(STATUS_BY_AGE.find((b) => ageDays <= b.maxDays)!.weights)
    if (source === 'W' && (status === 'calculation' || status === 'remind')) status = 'pending'
    const client = faker.datatype.boolean(0.35) ? faker.helpers.arrayElement(clients.slice(0, SEED_CLIENTS.length)) : faker.helpers.arrayElement(generatedClientsList)
    let deadline = addMinutes(created, faker.number.int({ min: 2, max: 5 }) * 24 * 60)
    deadline.setHours(18, 0, 0, 0)
    let deadlineTime = false
    // A few urgent (1–3 h left) and overdue rows among the active ones
    if (!['successful', 'canceled', 'returned', 'shipped', 'calculation', 'remind'].includes(status)) {
      if (urgentLeft > 0 && ageDays < 3) {
        urgentLeft--
        deadline = addMinutes(DEMO_NOW, 70 + urgentLeft * 55)
        deadlineTime = true
      } else if (overdueLeft > 0 && ageDays > 2) {
        overdueLeft--
        deadline = subDays(DEMO_NOW, overdueLeft + 1)
        deadline.setHours(18, 0, 0, 0)
      } else if (deadline < DEMO_NOW) {
        deadline = addMinutes(DEMO_NOW, faker.number.int({ min: 1, max: 4 }) * 24 * 60)
        deadline.setHours(18, 0, 0, 0)
      }
    }
    const deliveryType = faker.helpers.weightedArrayElement<DeliveryType>([
      { value: 'np', weight: 6 },
      { value: 'pickup', weight: 3 },
      { value: 'taxi', weight: 1 },
    ])
    const city = faker.helpers.arrayElement(NP_CITIES.slice(0, 4))
    const delivery: OrderDelivery =
      deliveryType === 'np'
        ? {
            type: 'np',
            ttn: ['done', 'waiting_delivery', 'shipped', 'successful', 'returned'].includes(status) || faker.datatype.boolean(0.15) ? ttn() : null,
            city,
            point: faker.datatype.boolean(0.85) ? `відд. №${faker.number.int({ min: 1, max: 60 })}` : 'адресна',
          }
        : deliveryType === 'pickup'
          ? { type: 'pickup', ttn: null, city: 'Київ', point: SEED_BRANCHES[0].name }
          : { type: 'taxi', ttn: null, city: 'Київ', point: `${faker.location.street()}, ${faker.number.int({ min: 1, max: 90 })}` }
    const inProduction = ['execution', 'printing', 'printed', 'postprint'].includes(status)
    const number = nextNumber(source)
    push({
      number,
      created,
      client,
      total: Math.round(faker.number.int({ min: 280, max: 24_000 }) / 10) * 10,
      status,
      payment: paymentFor(status),
      method: status === 'calculation' ? null : faker.helpers.arrayElement(PAYMENT_METHODS),
      delivery,
      deadline,
      deadlineTime,
      channel: source === 'O' ? faker.helpers.weightedArrayElement<SalesChannel>([
        { value: 'offline', weight: 7 },
        { value: 'viber', weight: 2 },
        { value: 'telegram', weight: 1 },
      ]) : faker.helpers.weightedArrayElement(CHANNELS),
      manager: faker.helpers.arrayElement(managers),
      executors: inProduction || ['done', 'shipped', 'successful'].includes(status) ? faker.helpers.arrayElements(execs, { min: 1, max: 2 }) : [],
      summary: `${faker.helpers.arrayElement(summaries)} · ${faker.helpers.arrayElement([100, 200, 300, 500, 1000, 2000])} шт`,
      preflight: inProduction && faker.datatype.boolean(0.08) ? 'Макет: 150 dpi' : undefined,
    })
  }

  orders.sort((a, b) => b.created_at.localeCompare(a.created_at))
  for (const c of clients) {
    const own = orders.filter((x) => x.customer_id === c.id)
    c.orders_count = own.length + (c.contract ? 20 : 0)
    c.orders_sum = Math.round(own.reduce((s, x) => s + Number(x.total_price), 0))
  }

  const model = clientModel(clients, orders)
  const merged = seedSuperOrders({ orders, companies, skip: handNumbers, ...model })

  return {
    version: VERSION,
    users: [...DEMO_USERS],
    currentUserId: DEMO_USERS[0].id,
    ownCompanies: seedOwnCompanies(),
    branches: structuredClone(SEED_BRANCHES),
    categories,
    products,
    staff,
    clients,
    orders,
    items: {},
    comments: [],
    outbox: [],
    history: [],
    notifications: {},
    trash: [],
    purgeLog: [],
    dashboards: {},
    tableSettings: {},
    orderTabs: {},
    ...model,
    notClients: [],
    supplierCards: {},
    ...merged,
    // after the super-orders: they take their orders and change how those are paid
    money: seedMoney({ orders, ...merged }),
    shipments: {},
    printForms: [],
    contractBook: seedContracts(model),
    // «ФОП Смолов» is left without a connection to show that state
    delivery: seedDelivery(SELLER_COMPANIES[1].id),
    bafOrders: [],
    prepress: { base: baseTech(), checks: {}, impositions: {} },
    cnstProducts: seedConstructorProducts(new Date()),
    garmentTemplates: seedGarments(new Date()),
    employees: seedEmployees(),
    schedules: structuredClone(SCHEDULES),
    shifts: seedShifts(),
    workNorms: seedNorms(),
    planSettings: { [SEED_BRANCHES[0].id]: { ...PLAN_SETTINGS } },
    workPins: {},
  }
}

function clientModel(clients: ClientCompany[], orders: Order[]) {
  const m = buildClientModel(clients, orders)
  return { contacts: m.contacts, clientCompanies: m.companies, members: m.members }
}

function load(): MockDb {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as MockDb
      if (parsed.version === VERSION) return { ...parsed, outbox: parsed.outbox ?? [] }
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
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
  } catch {
    // previews of designs can fill the storage of the browser: the data stays until the page is reloaded
    console.warn('Mock data is not saved: the storage is full')
  }
}

export function resetDb() {
  db = seed()
  saveDb()
}

/** the branch where the orders are printed: its hours are the frame of the plan */
/** rules of the ready time of a branch; a new one starts with the rules of the first */
export const planSettingsOf = (branchId: string): PlanSettings => db.planSettings[branchId] ?? Object.values(db.planSettings)[0]

/** the first branch with a workshop: words of the chats and forms that do not know the branch of an order */
export const workshop = (): Branch => db.branches.find((b) => b.workshop) ?? db.branches[0]

export function findUser(id: string): User | undefined {
  return db.users.find((u) => u.id === id)
}

export function userByRole(role: Role): User {
  return db.users.find((u) => u.role.role === role) ?? db.users.find((u) => u.roles?.includes(role)) ?? db.users[0]
}
