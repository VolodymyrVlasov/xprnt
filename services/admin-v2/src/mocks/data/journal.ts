/**
 * Hand-written journal data copied from the artboards
 * (screens/05-orders-journal/Orders-Table.html, 09-mega-menu/*, 08-order-new/*).
 */
import type { ClientCompany, DeliveryType, OrderStatus, PaymentMethod, PaymentStatus, SalesChannel } from '@/types'

export interface SeedClient {
  name: string
  kind: 'company' | 'person'
  contact: string
  phone?: string
  email?: string
  messengers?: string[]
  edrpou?: string
  iban?: string
  address?: string
  vat?: string
  contract?: ClientCompany['contract'] & object
  since?: string
  vchasno?: boolean
  extraContacts?: Array<{ name: string; phone?: string; email?: string }>
}

export const SEED_CLIENTS: SeedClient[] = [
  {
    name: 'ГО «Відкрите місто»',
    kind: 'company',
    contact: 'Софія Лисенко',
    phone: '+380634107215',
    email: 'sofia@vidkryte.org',
    messengers: ['Viber', 'Telegram'],
    edrpou: '41022876',
    iban: 'UA21 3052 9900 0002 6006 0350 7890',
    address: 'Київ, вул. Січових Стрільців, 21',
    vat: 'Неплатник ПДВ',
    contract: { number: '№ 14/2026', terms: 'оплата за місяць', until: '31.12.2026', debt: 12_350, limit: 50_000, billing: { kind: 'period', every: 'month' } },
    since: '03.2024',
    vchasno: true,
    extraContacts: [{ name: 'Андрій Коваль', email: 'buh@vidkryte.org' }],
  },
  {
    name: 'ТОВ «Кавова гільдія»',
    kind: 'company',
    contact: 'Ірина Мельник',
    phone: '+380672145590',
    email: 'i.melnyk@kava-guild.ua',
    messengers: ['Telegram'],
    edrpou: '43517290',
    iban: 'UA54 3220 0100 0002 6005 3301 2244',
    address: 'Київ, вул. Хрещатик, 22',
    vat: 'Платник ПДВ',
    contract: { number: '№ 08/2025', terms: 'оплата за набіганням суми', until: '31.12.2026', debt: 0, limit: 60_000, billing: { kind: 'sum', amount: 40_000 } },
    since: '09.2023',
    vchasno: true,
  },
  { name: 'Кавʼярня «Ранок»', kind: 'company', contact: 'Олег Дмитренко', phone: '+380501238844', since: '11.2026' },
  { name: 'ФОП Кравчук М. П.', kind: 'company', contact: 'Марія Кравчук', phone: '+380937001122', edrpou: '3245109876', since: '06.2025' },
  { name: 'ТОВ «Тепла хата»', kind: 'company', contact: 'Віталій Гребенюк', phone: '+380663320011', edrpou: '44310877', since: '02.2025' },
  { name: 'ФОП Ткаченко А. В.', kind: 'company', contact: 'Андрій Ткаченко', phone: '+380974410290', edrpou: '3011204567', since: '04.2024' },
  { name: 'Studio Brava', kind: 'company', contact: 'Марта Олійник', phone: '+380683307766', email: 'marta@brava.studio', messengers: ['Viber'], since: '01.2025' },
  { name: 'Іван Петренко', kind: 'person', contact: 'приватна особа', phone: '+380509911223', since: '11.2026' },
  { name: 'ТОВ «Агро-Схід»', kind: 'company', contact: 'Дмитро Козак', phone: '+380577002233', edrpou: '40155832', vat: 'Платник ПДВ', contract: { number: '№ 21/2026', terms: 'оплата раз на два тижні', until: '31.12.2026', debt: 0, limit: 80_000, billing: { kind: 'period', every: 'twoWeeks' } }, since: '05.2024', vchasno: true },
  { name: 'Кондитерська «Мед і Мак»', kind: 'company', contact: 'Оксана Гуменюк', phone: '+380631102030', since: '08.2025' },
  { name: 'ТОВ «Сінергія Мед»', kind: 'company', contact: 'Наталія Бойко', phone: '+380445009910', edrpou: '42988103', vat: 'Платник ПДВ', since: '10.2023', vchasno: true },
  { name: 'ТОВ «Будмаркет Захід»', kind: 'company', contact: 'Ігор Савчин', phone: '+380322200188', edrpou: '39004512', since: '07.2024' },
  { name: 'ФОП Мельничук Р. С.', kind: 'company', contact: 'Роман Мельничук', phone: '+380972201122', since: '03.2025' },
  { name: 'ФОП Шевчук Р. В.', kind: 'company', contact: 'Роман Шевчук', phone: '+380976003108', since: '12.2024' },
  { name: 'Студія «Лінія»', kind: 'company', contact: 'Марта Іваненко', phone: '+380934551270', since: '05.2025' },
]

export interface SeedStaff {
  name: string
  role: 'manager' | 'exec'
  title: string
}

/** Managers and production staff (Система → Працівники); demo login users are added in db.ts. */
export const SEED_STAFF: SeedStaff[] = [
  { name: 'Олена Ковальчук', role: 'manager', title: 'Менеджер' },
  { name: 'Олексій Ткач', role: 'exec', title: 'Друкар · широкоформат' },
  { name: 'Василь Гнатюк', role: 'exec', title: 'Друкар · цифровий друк' },
  { name: 'Наталія Романюк', role: 'exec', title: 'Післядрук · порізка' },
]

export interface SeedOrder {
  number: string
  created: string
  client: string
  contact?: string
  total: number
  status: OrderStatus
  payment: PaymentStatus
  method?: PaymentMethod
  delivery: { type: DeliveryType; ttn?: string; city?: string; point?: string }
  deadline: string
  deadlineTime?: boolean
  channel: SalesChannel
  /** null = «Нове» (not accepted by a manager yet) */
  manager: string | null
  executors?: string[]
  summary: string
  preflight?: string
}

/** Rows visible on Orders-Table.html (times relative to the demo «now» 25.11.2026 14:20). */
export const SEED_ORDERS: SeedOrder[] = [
  // «Нові замовлення» — from the site, no manager yet
  { number: 'W-2494', created: '2026-11-25T14:12', client: 'Кавʼярня «Ранок»', total: 1480, status: 'pending', payment: 'pending', method: 'liqpay', delivery: { type: 'np', city: 'Київ', point: 'відд. №8' }, deadline: '2026-11-28T18:00', channel: 'site', manager: null, summary: 'Наліпки круглі Ø 50 мм · 500 шт' },
  { number: 'W-2493', created: '2026-11-25T13:58', client: 'ФОП Кравчук М. П.', total: 620, status: 'pending', payment: 'pending', method: 'liqpay', delivery: { type: 'pickup', point: 'Поділ' }, deadline: '2026-11-27T18:00', channel: 'site', manager: null, summary: 'Візитки 90 × 50 мм · 200 шт' },
  { number: 'W-2492', created: '2026-11-25T13:40', client: 'ТОВ «Тепла хата»', total: 9350, status: 'pending', payment: 'pending', method: 'bank', delivery: { type: 'np', city: 'Львів', point: 'відд. №12' }, deadline: '2026-12-02T18:00', channel: 'telegram', manager: null, summary: 'Буклет А4 → А5 · 1 000 шт' },
  { number: 'W-2491', created: '2026-11-25T12:31', client: 'Studio Brava', total: 2140, status: 'pending', payment: 'pending', method: 'monopay', delivery: { type: 'np', city: 'Київ', point: 'адресна' }, deadline: '2026-11-30T18:00', channel: 'viber', manager: null, summary: 'Наліпки на аркушах А4 · 50 арк.' },
  { number: 'W-2490', created: '2026-11-25T11:05', client: 'Іван Петренко', total: 380, status: 'pending', payment: 'pending', method: 'liqpay', delivery: { type: 'pickup', point: 'Поділ' }, deadline: '2026-11-27T12:00', channel: 'site', manager: null, summary: 'Постер А2 · 2 шт' },

  // «Замовлення» — accepted
  { number: 'W-2481', created: '2026-11-25T09:14', client: 'ТОВ «Кавова гільдія»', total: 4860, status: 'printing', payment: 'paid', method: 'liqpay', delivery: { type: 'np', ttn: '20450987654321', city: 'Київ', point: 'відд. №12' }, deadline: '2026-11-26', channel: 'site', manager: 'Олена Ковальчук', executors: ['Максим Руденко', 'Василь Гнатюк'], summary: 'Наліпки круглі Ø 50 мм · 1 000 шт' },
  { number: 'O-0937', created: '2026-11-25T08:52', client: 'ФОП Ткаченко А. В.', total: 1250, status: 'execution', payment: 'paid', method: 'cash', delivery: { type: 'pickup', point: 'Поділ' }, deadline: '2026-11-27', channel: 'offline', manager: 'Олена Ковальчук', executors: ['Максим Руденко'], summary: 'Візитки 90 × 50 мм · 500 шт' },
  { number: 'W-2480', created: '2026-11-24T18:40', client: 'Studio Brava', total: 12340, status: 'execution', payment: 'paid', method: 'bank', delivery: { type: 'np', city: 'Нова Пошта', point: 'адресна' }, deadline: '2026-11-28', channel: 'viber', manager: 'Олена Ковальчук', executors: ['Олексій Ткач'], summary: 'Банер 3 × 1 м · 4 шт', preflight: 'Макет: 150 dpi' },
  { number: 'W-2479', created: '2026-11-24T16:05', client: 'Іван Петренко', total: 640, status: 'pending', payment: 'pending', method: 'liqpay', delivery: { type: 'np', city: 'Львів', point: 'відд. №5' }, deadline: '2026-11-29', channel: 'site', manager: 'Ірина Коваль', summary: 'Листівки А6 · 100 шт' },
  { number: 'O-0936', created: '2026-11-24T11:22', client: 'ГО «Відкрите місто»', total: 8900, status: 'printed', payment: 'paid', method: 'bank', delivery: { type: 'pickup', point: 'Поділ' }, deadline: '2026-11-25T16:00', deadlineTime: true, channel: 'offline', manager: 'Олена Ковальчук', executors: ['Наталія Романюк'], summary: 'Листівки А6 · 2 000 шт' },
  { number: 'W-2477', created: '2026-11-23T20:17', client: 'ТОВ «Агро-Схід»', total: 23750, status: 'postprint', payment: 'paid', method: 'bank', delivery: { type: 'np', city: 'Харків', point: 'відд. №41' }, deadline: '2026-11-24', channel: 'email', manager: 'Олена Ковальчук', executors: ['Наталія Романюк'], summary: 'Календар настінний · 300 шт' },
  { number: 'W-2476', created: '2026-11-23T14:03', client: 'Кондитерська «Мед і Мак»', total: 2180, status: 'done', payment: 'paid', method: 'monopay', delivery: { type: 'np', city: 'Київ', point: 'відд. №3' }, deadline: '2026-11-25T18:00', deadlineTime: true, channel: 'telegram', manager: 'Ірина Коваль', summary: 'Наліпки на аркушах · 120 арк.' },
  // referenced by the dashboard widgets
  { number: 'W-2471', created: '2026-11-19T10:40', client: 'ТОВ «Сінергія Мед»', total: 6420, status: 'paid', payment: 'paid', method: 'bank', delivery: { type: 'np', city: 'Київ', point: 'відд. №1' }, deadline: '2026-11-22', channel: 'email', manager: 'Олена Ковальчук', summary: 'Буклет А4 → євро · 2 000 шт' },
  { number: 'W-2474', created: '2026-11-21T15:12', client: 'ТОВ «Сінергія Мед»', total: 3300, status: 'done', payment: 'paid', method: 'bank', delivery: { type: 'pickup', point: 'Поділ' }, deadline: '2026-11-26', channel: 'email', manager: 'Олена Ковальчук', summary: 'Буклет А4 → А5 · 300 шт' },
  { number: 'O-0929', created: '2026-11-19T12:00', client: 'ТОВ «Будмаркет Захід»', total: 14800, status: 'pending', payment: 'pending', method: 'bank', delivery: { type: 'taxi', point: 'вул. Велика Васильківська, 72' }, deadline: '2026-11-30', channel: 'offline', manager: 'Ірина Коваль', summary: 'Банер сітка · 6 шт' },
  { number: 'O-0941', created: '2026-11-22T10:02', client: 'ФОП Мельничук Р. С.', total: 950, status: 'done', payment: 'paid', method: 'cash', delivery: { type: 'pickup', point: 'Поділ' }, deadline: '2026-11-26', channel: 'offline', manager: 'Ірина Коваль', summary: 'Візитки 90 × 50 мм · 500 шт' },
  { number: 'O-0938', created: '2026-11-21T09:40', client: 'ФОП Шевчук Р. В.', total: 760, status: 'calculation', payment: 'pending', delivery: { type: 'pickup', point: 'Поділ' }, deadline: '2026-11-28', channel: 'offline', manager: 'Ірина Коваль', summary: 'Візитки 90 × 50 мм · 200 шт' },
  { number: 'O-0931', created: '2026-11-20T16:30', client: 'Студія «Лінія»', total: 5400, status: 'remind', payment: 'pending', delivery: { type: 'np', city: 'Одеса', point: 'відд. №7' }, deadline: '2026-11-29', channel: 'offline', manager: 'Олена Ковальчук', summary: 'Каталог А5 на скобі · 200 шт' },
]

export const NP_CITIES = ['Київ', 'Львів', 'Харків', 'Одеса', 'Дніпро', 'Вінниця', 'Запоріжжя', 'Івано-Франківськ', 'Тернопіль', 'Чернігів']

export const NP_WAREHOUSES: Record<string, string[]> = {
  Київ: ['Відділення №1 · вул. Пирогівський шлях, 135', 'Відділення №3 · вул. Слобожанська, 13', 'Відділення №8 · вул. Набережно-Хрещатицька, 33', 'Відділення №12 · вул. Хрещатик, 22', 'Поштомат №5501 · ТРЦ «Глобус»'],
  Львів: ['Відділення №5 · вул. Городоцька, 120', 'Відділення №12 · вул. Шевченка, 60', 'Відділення №30 · просп. Чорновола, 59'],
  Харків: ['Відділення №41 · просп. Науки, 9', 'Відділення №2 · вул. Полтавський Шлях, 56'],
  Одеса: ['Відділення №7 · вул. Дерибасівська, 10', 'Відділення №20 · вул. Генуезька, 5'],
}

export const PICKUP_BRANCHES = [
  { id: 'podil', name: 'Поділ', address: 'Київ, вул. Межигірська, 12', hours: 'Пн–Пт 9:00–19:00 · Сб 10:00–16:00', phone: '+380440000000', shelf: 'Полиця видачі B-3' },
  { id: 'livyi', name: 'Лівий берег', address: 'Київ, просп. Броварський, 17', hours: 'Пн–Пт 9:00–19:00', phone: '+380440000001', shelf: 'Полиця видачі A-1' },
]
