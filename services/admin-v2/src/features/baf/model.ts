/**
 * Import from BAF without a screen: rows of the lists become drafts, drafts with the corrections of a person are
 * checked against the system and against each other, and the chosen ones become the body of the request.
 */
import { records } from '@/features/import/columns'
import type { Mapping } from '@/features/import/columns'
import type { Group, Item, Unit } from '@/features/nomenclature/types'
import { formatPhone, normalizePhone, phoneValid } from '@/lib/phone'

import type { BafIndex, BafKind, BafLine, ClientRow, CompanyPart, ContactPart, ImportLists, ItemRowIn, MergeTarget, OrderRowIn } from './types'
import { amount, dateOf, documentOf, isClosed, isLegal, isPack, isRollUnit, isService, isSoleTrader, isSquare, isWalkIn, methodOf, orderKey, packOf, personOf, phonesOf, rollWidthOf, round, sheetOf } from './values'

export type RowState = 'new' | 'update' | 'check' | 'double' | 'error' | 'skip'
export interface Verdict {
  state: RowState
  /** why it cannot be written or needs a look */
  reason?: string
}
type Raw = Record<string, string>

// ---------------------------------------------------------------- drafts: what the file says and what a person chose

export type Make = 'contact' | 'company' | 'both' | 'merge' | 'supplier' | 'skip'
export const MAKE_LABEL: Record<Make, string> = { contact: 'Контакт', company: 'Компанія', both: 'Контакт і компанія', merge: 'Обʼєднати', supplier: 'Постачальник', skip: 'Не імпортувати' }

export interface ClientDraft {
  key: string
  code: string
  /** as in BAF */
  title: string
  raw: string
  /** by the rules */
  natural: Exclude<Make, 'merge'>
  /** a person's choice */
  make: Make | null
  contact: ContactPart
  company: CompanyPart
  note: string
  /** the rules are not certain */
  doubt: string | null
  checked: boolean
}

export interface ItemDraft {
  key: string
  code: string
  title: string
  unit: string
  raw: string
  name: string
  shortName: string
  description: string
  /** the group as the file names it */
  groupName: string
  article: string
  supplier: string
  /** «Не імпортувати» */
  skip: boolean
  service: boolean
  groupId: string | null
  /** the group was found by the name, not chosen */
  guessed: boolean
  carrier: Item['carrier']
  w: number
  h: number
  rollWidth: number
  /** sheets in a pack, metres in a roll; null — the unit is not a pack */
  per: number | null
  pack: boolean
  /** ₴ and quantity in the unit of BAF */
  bafCost: number | null
  bafStock: number
  /** the file has a column of the stock */
  hasStock: boolean
  /** typed over the calculated ones */
  cost: number | null
  stock: number | null
  checked: boolean
}

export type How = 'history' | 'open' | 'skip'
export const HOW_LABEL: Record<How, string> = { history: 'Історія', open: 'Незавершене', skip: 'Не імпортувати' }

export interface OrderDraft {
  key: string
  number: string
  date: string | null
  clientCode: string
  clientName: string
  total: number | null
  paid: number
  state: string
  payment: string
  manager: string
  deadline: string | null
  lines: BafLine[]
  how: How | null
  /** found by hand: contact, company of the system or a row of the import */
  client: OrderRowIn['client'] | null
  /** the same number and day stands twice */
  repeated: boolean
  checked: boolean
}

export interface Source {
  kind: BafKind
  rows: string[][]
  mapping: Mapping
}
export type Whom = 'buyers' | 'suppliers' | 'all'
export interface Drafts {
  clients: ClientDraft[]
  items: ItemDraft[]
  orders: OrderDraft[]
}

const join = (xs: (string | undefined)[]) => xs.map((x) => x?.trim()).filter(Boolean).join(' · ')
const uniqueKeys = (prefix: string) => {
  const seen = new Map<string, number>()
  return (id: string) => {
    const n = seen.get(id) ?? 0
    seen.set(id, n + 1)
    return `${prefix}:${id}${n ? `#${n}` : ''}`
  }
}

function clientDraft(r: Raw, key: string, supplier: boolean): ClientDraft {
  const name = r.name.trim()
  const full = (r.fullName ?? '').trim()
  const code = (r.edrpou ?? '').replace(/\D/g, '')
  const trader = isSoleTrader(`${name} ${full}`) || code.length === 10
  const legal = !trader && (code.length === 8 || isLegal(name) || isLegal(full))
  // «Гнатюк Марія, бухгалтер Ніна»: the first one is the contact
  const people = (r.person ?? '').split(/[,;]/).map((x) => x.trim()).filter(Boolean)
  const bare = name.replace(/\([^)]*\)/g, '')
  const person = people.length ? personOf(people[0]) : personOf(trader && isSoleTrader(full) ? full : bare)
  const looks = personOf(bare)
  const natural: ClientDraft['natural'] = supplier ? 'supplier' : isWalkIn(name) ? 'skip' : legal ? (people.length ? 'both' : 'company') : trader ? 'both' : 'contact'
  const own = natural === 'company' ? { last: '', first: '' } : person
  const doubt =
    natural === 'company' ? 'Компанія без контакту' : natural === 'contact' && !looks.sure && !people.length ? 'Не схоже на імʼя людини' : natural === 'both' && !person.sure ? 'Перевірте імʼя контакту' : people.length > 1 ? 'Кілька контактних осіб' : code && code.length !== 8 && code.length !== 10 ? 'Код не схожий на ЄДРПОУ чи ІПН' : null
  const phones = phonesOf(r.phone ?? '')
  return {
    key,
    code: r.code.trim(),
    title: name,
    raw: join([r.person || full || name, r.phone, r.email, r.edrpou, r.address]),
    natural,
    make: null,
    contact: { last: own.last, first: own.first, phones, email: (r.email ?? '').trim().toLowerCase() },
    company: { name: trader && isSoleTrader(full) ? `ФОП ${full.replace(/фізична особа[\s-]+підприємець|(^|\s)ФОП(?=\s)/i, '').trim()}` : name, fullName: full, code, iban: (r.iban ?? '').replace(/\s/g, '').toUpperCase(), address: (r.address ?? '').trim() },
    note: (r.note ?? '').trim(),
    doubt: natural === 'supplier' || natural === 'skip' ? null : doubt,
    checked: false,
  }
}

const words = (s: string) => s.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length >= 4).map((w) => (w.length > 5 ? w.slice(0, -1) : w))
/** the group whose names share the longest and the rarest words with the name */
export function groupGuesser(groups: Pick<Group, 'id' | 'name'>[], items: Pick<Item, 'name' | 'groupId'>[]) {
  const vocab = groups.map((g) => ({ id: g.id, own: new Set(words(g.name)), items: new Set(items.filter((i) => i.groupId === g.id).flatMap((i) => words(i.name))) }))
  const spread = new Map<string, number>()
  for (const v of vocab) for (const w of new Set([...v.own, ...v.items])) spread.set(w, (spread.get(w) ?? 0) + 1)
  return (name: string): string | null => {
    // «Color Copy» and «ColorCopy» are one word
    const text = name.toLowerCase().replace(/[^\p{L}]/gu, '')
    let best: { id: string; score: number } | null = null
    let second = 0
    for (const v of vocab) {
      let score = 0
      for (const w of v.own) if (text.includes(w)) score += (2 * w.length) / 5 / spread.get(w)!
      for (const w of v.items) if (!v.own.has(w) && text.includes(w)) score += w.length / 5 / spread.get(w)!
      if (score > (best?.score ?? 0)) {
        second = best?.score ?? 0
        best = { id: v.id, score }
      } else second = Math.max(second, score)
    }
    return best && best.score >= 0.5 && best.score > second * 1.3 ? best.id : null
  }
}

const fold = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
/** the group of the file by its name; two folders may hold groups of one name, then a person chooses */
const groupNamed = (groups: Pick<Group, 'id' | 'name'>[], name: string) => {
  const found = groups.filter((g) => fold(g.name) === fold(name))
  return found.length === 1 ? found[0].id : null
}

function itemDraft(r: Raw, key: string, groups: Pick<Group, 'id' | 'name'>[], guess: (name: string) => string | null, unitOf: (groupId: string | null) => Unit | undefined, defaultPer: number | null = null): ItemDraft {
  const name = r.name.trim()
  const unit = (r.unit ?? '').trim()
  const service = isService(name, unit, r.type ?? '')
  const groupName = (r.group ?? '').trim()
  const groupId = service ? null : groupName ? groupNamed(groups, groupName) : guess(name)
  // a size in its own column wins over the one in the name
  const size = (text: string | undefined) => Math.max(0, amount(text ?? '') ?? 0) || null
  const [w, h, length] = [size(r.width), size(r.height), size(r.rollLength)]
  const sheet = sheetOf(name)
  const width = w ?? rollWidthOf(name)
  const target = unitOf(groupId)
  const carrier = !h && (length || (!sheet && (width !== null || isRollUnit(unit) || target === 'm2' || target === 'mp'))) ? 'roll' : 'sheet'
  const pieces = !(w && h) && (target === 'pcs' || (!sheet && !h && carrier === 'sheet'))
  const pack = isPack(unit)
  return {
    key,
    code: (r.code ?? '').trim(),
    title: name,
    unit,
    raw: join([r.cost?.trim() && `${r.cost.trim().replace(/\s*₴$/, '')} ₴${unit && ` за ${unit}`}`, r.stock?.trim() && `залишок ${r.stock.trim()} ${unit}`, r.supplier]),
    name,
    shortName: (r.shortName ?? '').trim(),
    description: (r.description ?? '').trim(),
    groupName,
    article: (r.article ?? '').trim(),
    supplier: (r.supplier ?? '').trim(),
    skip: service,
    service,
    groupId,
    guessed: !groupName && groupId !== null,
    carrier,
    w: pieces || carrier === 'roll' ? 0 : (w ?? sheet?.[0] ?? 0),
    h: pieces || carrier === 'roll' ? 0 : (h ?? sheet?.[1] ?? 0),
    rollWidth: carrier === 'roll' ? (width ?? 0) : 0,
    per: carrier === 'roll' && length ? length : pack ? (packOf(name) ?? defaultPer) : null,
    pack,
    bafCost: amount(r.cost ?? ''),
    bafStock: amount(r.stock ?? '') ?? 0,
    hasStock: r.stock !== undefined,
    cost: null,
    stock: null,
    checked: false,
  }
}

function linesOf(sources: Source[]) {
  const byDay = new Map<string, BafLine[]>()
  const byNumber = new Map<string, BafLine[]>()
  for (const s of sources.filter((x) => x.kind === 'lines'))
    for (const r of records(s.rows, s.mapping)) {
      const doc = documentOf(r.number)
      const date = dateOf(r.date ?? '') ?? doc.date
      if (!doc.number || !r.name?.trim()) continue
      const qty = amount(r.qty) ?? 0
      const sum = amount(r.sum) ?? 0
      const line = { name: r.name.trim(), qty, unit: (r.unit ?? '').trim() || 'шт', price: amount(r.price ?? '') ?? (qty ? round(sum / qty) : 0), sum }
      const [map, key] = date ? [byDay, orderKey(doc.number, date)] : [byNumber, doc.number]
      map.set(key, [...(map.get(key) ?? []), line])
    }
  return { byDay, byNumber }
}

export type NomIndex = Pick<BafIndex, 'groups' | 'items'>

export function draftsOf(sources: Source[], nom: NomIndex, whom: Whom): Drafts {
  const rowsOf = (kind: BafKind) => sources.filter((s) => s.kind === kind).flatMap((s) => records(s.rows, s.mapping))
  const clientKey = uniqueKeys('c')
  const itemKey = uniqueKeys('n')
  const isSupplier = (r: Raw) => /постач/i.test(r.role ?? '') && !/покуп/i.test(r.role ?? '')
  const clients = rowsOf('clients')
    .filter((r) => r.name?.trim())
    .filter((r) => whom === 'all' || isSupplier(r) === (whom === 'suppliers'))
    .map((r) => clientDraft(r, clientKey(r.code.trim() || r.name.trim()), isSupplier(r)))

  const guess = groupGuesser(nom.groups, nom.items)
  const unitOf = (id: string | null) => nom.groups.find((g) => g.id === id)?.unit
  const items = rowsOf('items')
    .filter((r) => r.name?.trim())
    .map((r) => itemDraft(r, itemKey((r.code ?? '').trim() || r.name.trim()), nom.groups, guess, unitOf))

  const lines = linesOf(sources)
  const raw = rowsOf('orders').filter((r) => r.number?.trim())
  const numbers = new Map<string, number>()
  const parsed = raw.map((r) => {
    const doc = documentOf(r.number)
    numbers.set(doc.number, (numbers.get(doc.number) ?? 0) + 1)
    return { r, number: doc.number, date: dateOf(r.date) ?? doc.date }
  })
  const orderId = uniqueKeys('o')
  const orders = parsed.map(({ r, number, date }): OrderDraft => {
    const id = orderKey(number, date ?? '')
    const key = orderId(id)
    return {
      key,
      number,
      date,
      clientCode: (r.clientCode ?? '').trim(),
      clientName: (r.client ?? '').trim(),
      total: amount(r.total),
      paid: amount(r.paid ?? '') ?? 0,
      state: (r.state ?? '').trim(),
      payment: (r.payment ?? '').trim(),
      manager: (r.manager ?? '').trim(),
      deadline: dateOf(r.deadline ?? ''),
      // without a day the lines of two orders with one number cannot be told apart
      lines: lines.byDay.get(id) ?? (numbers.get(number) === 1 ? lines.byNumber.get(number) : undefined) ?? [],
      how: null,
      client: null,
      repeated: key.includes('#'),
      checked: false,
    }
  })
  return { clients, items, orders }
}

// ---------------------------------------------------------------- check: clients

export interface CheckedClient extends Verdict {
  d: ClientDraft
  make: Make
  /** the similar record */
  match: (MergeTarget & { name: string }) | null
  /** already imported */
  known: boolean
  /** is written: the state allows it and nobody switched it off */
  on: boolean
}
/** switched by hand: key → on */
export type Picks = ReadonlyMap<string, boolean>
const writable = (s: RowState) => s !== 'error' && s !== 'skip'
const picked = (picks: Picks, key: string, s: RowState) => writable(s) && (picks.get(key) ?? true)
const first = <K, V>(m: Map<K, V>, k: K, v: V) => void (m.has(k) || m.set(k, v))

export const personName = (c: ContactPart) => `${c.first} ${c.last}`.trim()

export function checkClients(drafts: ClientDraft[], ix: BafIndex, picks: Picks): CheckedClient[] {
  const codes = new Set([...ix.contacts, ...ix.companies].flatMap((x) => x.bafCodes))
  const phones = new Map<string, MergeTarget & { name: string }>()
  const emails = new Map<string, MergeTarget & { name: string }>()
  const taxes = new Map<string, MergeTarget & { name: string }>()
  for (const c of ix.contacts) {
    const t = { by: 'contact' as const, id: c.id, name: c.name }
    c.phones.forEach((p) => first(phones, p, t))
    c.emails.forEach((e) => first(emails, e.toLowerCase(), t))
  }
  for (const c of ix.companies) if (c.code) first(taxes, c.code, { by: 'company', id: c.id, name: c.name })
  const knownSuppliers = new Set(ix.suppliers.map((s) => s.name.toLowerCase()))
  const inFile = new Set<string>()

  return drafts.map((d): CheckedClient => {
    const known = codes.has(d.code) || (d.natural === 'supplier' && knownSuppliers.has(d.company.name.toLowerCase()))
    const { contact, company } = d
    const match = known || d.natural === 'skip' || d.natural === 'supplier' ? null : ((company.code && d.natural !== 'contact' ? taxes.get(company.code) : undefined) ?? contact.phones.map((p) => phones.get(p)).find(Boolean) ?? (contact.email ? emails.get(contact.email) : undefined) ?? null)
    const make = d.make === 'merge' && !match ? d.natural : (d.make ?? (match ? 'merge' : d.natural))
    const person = make === 'contact' || make === 'both'
    const error =
      make === 'skip'
        ? null
        : !d.code
          ? 'Немає коду BAF'
          : inFile.has(d.code)
            ? 'Такий код уже є у файлі'
            : person && !personName(contact)
              ? 'Немає імені контакту'
              : person && !contact.phones.length
                ? 'Немає телефону'
                : person && contact.phones.some((p) => !phoneValid(p))
                  ? `Телефон «${contact.phones.find((p) => !phoneValid(p))}» не розпізнано`
                  : make !== 'contact' && make !== 'merge' && !company.name
                    ? 'Немає назви компанії'
                    : null
    const doubt = make === 'company' && d.natural !== 'company' ? 'Компанія без контакту' : make === d.natural ? d.doubt : null
    const v: Verdict =
      make === 'skip' ? { state: 'skip', reason: 'Не імпортувати' } : error ? { state: 'error', reason: error } : match && !d.checked ? { state: 'double', reason: `Схожий: ${match.name}` } : doubt && !d.checked ? { state: 'check', reason: doubt } : { state: known || make === 'merge' ? 'update' : 'new' }
    const on = picked(picks, d.key, v.state)
    if (d.code) inFile.add(d.code)
    if (on && make !== 'supplier') {
      const t = { row: d.key, name: d.title }
      if (person) {
        contact.phones.forEach((p) => first(phones, p, { ...t, by: 'contact' }))
        if (contact.email) first(emails, contact.email, { ...t, by: 'contact' })
      }
      if (make !== 'contact' && company.code) first(taxes, company.code, { ...t, by: 'company' })
    }
    return { d, make, match, known, ...v, on }
  })
}

/** what the row leaves in the system, for the columns «Контакт» and «Компанія» */
export function partsOf(c: CheckedClient): { contact: string; company: string } {
  const { d, make, match } = c
  if (make === 'skip') return { contact: '', company: '' }
  if (make === 'supplier') return { contact: '', company: d.company.name }
  if (make === 'merge') return { contact: match?.by === 'contact' ? match.name : personName(d.contact), company: match?.by === 'company' ? match.name : d.natural === 'contact' ? '' : d.company.name }
  return { contact: make === 'company' ? '' : [d.contact.last, d.contact.first].filter(Boolean).join(' '), company: make === 'contact' ? '' : d.company.name }
}

function clientRow(c: CheckedClient): ClientRow {
  const { d, make, match } = c
  const as = make === 'merge' ? d.natural : make
  return {
    key: d.key,
    bafCode: d.code,
    note: d.note,
    ...(as !== 'company' || (make === 'merge' && match?.by === 'contact') ? { contact: d.contact } : {}),
    ...(as !== 'contact' ? { company: d.company } : {}),
    ...(match && make === 'merge' ? { merge: { by: match.by, id: match.id, row: match.row } } : {}),
    ...(match?.by === 'contact' && match.id && make !== 'merge' ? { duplicateOf: match.id } : {}),
  }
}

// ---------------------------------------------------------------- check: nomenclature

export interface CheckedItem extends Verdict {
  d: ItemDraft
  unit: Unit | null
  /** ₴ in the unit of the group */
  cost: number
  /** sheets, pieces or running metres */
  stock: number
  known: boolean
  on: boolean
}

/** price and stock of BAF units → ₴ for a unit of the group and sheets, pieces, running metres */
export function converted(d: ItemDraft, unit: Unit | null): { cost: number | null; stock: number } {
  const per = d.pack ? d.per : 1
  let cost = d.bafCost !== null && per ? d.bafCost / per : null
  let stock = per ? d.bafStock * per : 0
  if (d.carrier === 'roll' && d.rollWidth) {
    const wide = d.rollWidth / 1000
    if (isSquare(d.unit)) stock /= wide
    if (cost !== null && isSquare(d.unit) && unit === 'mp') cost *= wide
    if (cost !== null && !isSquare(d.unit) && unit === 'm2') cost /= wide
  }
  return { cost: d.cost ?? (cost === null ? null : round(cost)), stock: d.stock ?? round(stock) }
}

export function checkItems(drafts: ItemDraft[], ix: BafIndex, picks: Picks): CheckedItem[] {
  const codes = new Set(ix.items.flatMap((x) => (x.bafCode ? [x.bafCode] : [])))
  // a row without a code is found by the article, then by the name, as on the server
  const articles = new Set(ix.items.flatMap((x) => (x.article ? [fold(x.article)] : [])))
  const names = new Set(ix.items.map((x) => fold(x.name)))
  const units = new Map(ix.groups.map((g) => [g.id, g.unit]))
  const inFile = new Set<string>()
  return drafts.map((d): CheckedItem => {
    const same = d.code || `${fold(d.article)}|${fold(d.name)}`
    const known = d.code ? codes.has(d.code) : (d.article !== '' && articles.has(fold(d.article))) || names.has(fold(d.name))
    const unit = (d.groupId && units.get(d.groupId)) || null
    const { cost, stock } = converted(d, unit)
    const sheets = unit === 'sheet' && d.carrier === 'sheet'
    // an imported item keeps its own group and sizes, only cost and stock come from the file
    const error = inFile.has(same) ? (d.code ? 'Такий код уже є у файлі' : 'Такий самий рядок уже є у файлі') : !d.name ? 'Немає назви' : !known && !unit ? (d.groupName ? `Виберіть групу: «${d.groupName}» не знайдено` : 'Виберіть групу') : d.description.length > 500 ? 'Опис довший за 500 символів' : d.pack && !d.per ? (d.carrier === 'roll' ? 'Вкажіть метраж рулону' : 'Вкажіть кількість у пачці') : d.carrier === 'roll' && !d.rollWidth ? 'Вкажіть ширину рулону' : !known && sheets && !(d.w && d.h) ? 'Вкажіть розмір аркуша' : null
    const doubt = cost === null || cost <= 0 ? 'Немає собівартості' : d.bafStock < 0 ? 'Відʼємний залишок' : d.pack ? 'Перевірте перерахунок пачок' : !known && d.guessed && !sameWords(d, ix) ? 'Групу підібрано за назвою' : null
    const v: Verdict = d.skip ? { state: 'skip', reason: d.service ? 'Послуга' : 'Не імпортувати' } : error ? { state: 'error', reason: error } : doubt && !d.checked ? { state: 'check', reason: doubt } : { state: known ? 'update' : 'new' }
    inFile.add(same)
    return { d, unit, cost: cost ?? 0, stock: Math.max(0, stock), known, ...v, on: picked(picks, d.key, v.state) }
  })
}
/** the whole name of the group is in the name of the item: «Папір крейдований» is not «Постерний папір» */
const sameWords = (d: ItemDraft, nom: NomIndex) => {
  const text = d.title.toLowerCase().replace(/[^\p{L}]/gu, '')
  return words(nom.groups.find((g) => g.id === d.groupId)?.name ?? '').every((w) => text.includes(w))
}

const itemRow = ({ d, cost, stock }: CheckedItem): ItemRowIn => ({ key: d.key, bafCode: d.code, shortName: d.shortName, description: d.description, name: d.name, article: d.article, supplier: d.supplier, groupId: d.groupId ?? '', carrier: d.carrier, w: d.w, h: d.h, rollWidth: d.rollWidth, cost, stock: d.hasStock || d.stock !== null ? stock : null, rollLengthM: d.carrier === 'roll' ? d.per || 50 : 0 })

/** the unit a new group made for this row would have */
export const unitFor = (d: ItemDraft): Unit => (d.carrier === 'roll' ? (/м\.?\s*п|пог/i.test(d.unit) ? 'mp' : 'm2') : d.w && d.h ? 'sheet' : 'pcs')
/** the new group goes to these rows and to the others the file puts into the group of the same name */
export function withNewGroup(drafts: ItemDraft[], keys: string[], groupName: string, groupId: string): ItemDraft[] {
  const these = new Set(keys)
  return drafts.map((d) => (these.has(d.key) || (!d.skip && !d.groupId && groupName && fold(d.groupName) === fold(groupName)) ? { ...d, skip: false, groupId, guessed: false } : d))
}

// ---------------------------------------------------------------- check: orders

export interface CheckedOrder extends Verdict {
  d: OrderDraft
  how: How
  clientName: string | null
  ref: OrderRowIn['client'] | null
  known: boolean
  on: boolean
}

export function checkOrders(drafts: OrderDraft[], clients: CheckedClient[], ix: BafIndex, picks: Picks): CheckedOrder[] {
  const byCode = new Map<string, CheckedClient>()
  const byName = new Map<string, CheckedClient>()
  const byKey = new Map(clients.map((c) => [c.d.key, c]))
  for (const c of clients) {
    first(byCode, c.d.code, c)
    first(byName, c.d.title.toLowerCase(), c)
  }
  const names = new Map<string, string>()
  const inSystem = new Map<string, OrderRowIn['client']>()
  for (const c of ix.contacts) {
    names.set(c.id, c.name)
    first(inSystem, c.name.toLowerCase(), { contactId: c.id })
  }
  for (const c of ix.companies) {
    names.set(c.id, c.name)
    first(inSystem, c.name.toLowerCase(), { companyId: c.id })
  }
  // one code can be on the contact and on the company of one person
  const refs = new Map<string, OrderRowIn['client']>()
  for (const c of ix.contacts) for (const x of c.bafCodes) refs.set(x, { contactId: c.id })
  for (const c of ix.companies) for (const x of c.bafCodes) refs.set(x, { ...refs.get(x), companyId: c.id })
  const stored = new Set(ix.orders)

  return drafts.map((d): CheckedOrder => {
    const row = d.client ? (d.client.row ? byKey.get(d.client.row) : undefined) : ((d.clientCode ? byCode.get(d.clientCode) : undefined) ?? byName.get(d.clientName.toLowerCase()))
    const written = row?.on && row.make !== 'supplier'
    const ref = d.client && !d.client.row ? d.client : written ? { row: row.d.key } : (refs.get(d.clientCode) ?? (row ? refs.get(row.d.code) : undefined) ?? inSystem.get(d.clientName.toLowerCase()) ?? null)
    const how = d.how ?? (row?.state === 'skip' && !ref ? 'skip' : (d.state ? isClosed(d.state) : d.total !== null && d.paid >= d.total) ? 'history' : 'open')
    const known = Boolean(d.date) && stored.has(orderKey(d.number, d.date!))
    const error = !d.date ? 'Дату не розпізнано' : d.repeated ? 'Такий номер і дата вже є у файлі' : d.total === null ? 'Немає суми' : !ref ? (row ? 'Клієнт не імпортується' : 'Клієнта не знайдено') : null
    const sum = round(d.lines.reduce((n, l) => n + l.sum, 0))
    const doubt = !d.state && how === 'open' ? 'У файлі немає стану' : d.lines.length && Math.abs(sum - (d.total ?? 0)) > 0.01 ? 'Сума виробів не збігається із сумою замовлення' : how === 'open' && !d.lines.length ? 'Немає виробів' : null
    const v: Verdict = how === 'skip' ? { state: 'skip', reason: 'Не імпортувати' } : error ? { state: 'error', reason: error } : doubt && !d.checked ? { state: 'check', reason: doubt } : { state: known ? 'update' : 'new' }
    const name = ref ? (ref.row ? (byKey.get(ref.row)?.d.title ?? null) : (names.get(ref.companyId ?? ref.contactId ?? '') ?? null)) : (row?.d.title ?? null)
    return { d, how, ref, clientName: name, known, ...v, on: picked(picks, d.key, v.state) }
  })
}

const orderRow = ({ d, how, ref }: CheckedOrder): OrderRowIn => ({ key: d.key, number: d.number, date: d.date!, client: ref!, total: d.total!, paid: d.paid, state: d.state, payment: d.payment, method: methodOf(d.payment), manager: d.manager, deadline: d.deadline, open: how === 'open', lines: d.lines })

// ---------------------------------------------------------------- the request and the report

export interface Checked {
  clients: CheckedClient[]
  items: CheckedItem[]
  orders: CheckedOrder[]
}
export function checkAll(d: Drafts, ix: BafIndex, picks: Picks): Checked {
  const clients = checkClients(d.clients, ix, picks)
  return { clients, items: checkItems(d.items, ix, picks), orders: checkOrders(d.orders, clients, ix, picks) }
}
export const bodyOf = (c: Checked): ImportLists => ({
  clients: c.clients.filter((x) => x.on && x.make !== 'supplier').map(clientRow),
  suppliers: c.clients.filter((x) => x.on && x.make === 'supplier').map((x) => ({ key: x.d.key, name: x.d.company.name })),
  items: c.items.filter((x) => x.on).map(itemRow),
  orders: c.orders.filter((x) => x.on).map(orderRow),
})

/** rows left out, with the reason: corrected in BAF and imported again */
export function skippedRows(c: Checked): string[][] {
  const why = (x: Verdict) => (writable(x.state) ? 'Знято позначку' : (x.reason ?? ''))
  return [
    ...c.clients.filter((x) => !x.on).map((x) => ['Клієнти', x.d.code, x.d.title, why(x)]),
    ...c.items.filter((x) => !x.on).map((x) => ['Номенклатура', x.d.code, x.d.title, why(x)]),
    ...c.orders.filter((x) => !x.on).map((x) => ['Замовлення', x.d.number, x.d.clientName, why(x)]),
  ]
}

// ---------------------------------------------------------------- texts of the fields

export const phoneText = (phones: string[]) => phones.map(formatPhone).join(', ')
export const phonesFrom = (text: string) => text.split(/[,;]/).map((x) => normalizePhone(x)).filter(Boolean)

// ---------------------------------------------------------------- samples: invented data

export const SAMPLES: Record<BafKind, { file: string; rows: string[][] }> = {
  clients: {
    file: 'baf-kliienty.csv',
    rows: [
      ['Код', 'Найменування', 'Повне найменування', 'Код за ЄДРПОУ', 'Телефон', 'E-mail', 'Контактна особа', 'Юридична адреса', 'Група'],
      ['000001204', 'ФОП Гнатюк М. І.', 'Фізична особа-підприємець Гнатюк Марія Іванівна', '0000000000', '(050) 000-00-12', 'maria@example.com', 'Гнатюк Марія, бухгалтер Ніна', 'м. Київ, вул. Прикладна, 1', 'Покупці'],
      ['000001205', 'Кравець Олег', '', '', '0500000034', '', '', '', 'Покупці'],
      ['000001206', 'ТОВ «Приклад Плюс»', 'Товариство з обмеженою відповідальністю «Приклад Плюс»', '00000000', '', 'office@example.com', '', 'м. Київ, вул. Прикладна, 2', 'Покупці'],
      ['000001311', 'Кравець О. (візитки)', '', '', '050 000 00 34', '', '', '', 'Покупці'],
      ['000000001', 'Роздрібний покупець', '', '', '', '', '', '', 'Покупці'],
      ['000001312', 'Савчук', '', '', '', '', '', '', 'Покупці'],
      ['000000902', 'Папір-Трейд', '', '00000001', '', '', '', '', 'Постачальники'],
    ],
  },
  items: {
    file: 'baf-nomenklatura.csv',
    rows: [
      ['Код', 'Найменування', 'Артикул', 'Од.', 'Собівартість', 'Залишок', 'Постачальник', 'Тип номенклатури'],
      ['НМ-00121', 'Папір Color Copy 200 SRA3', 'CC200SRA3', 'пач', '1120,00', '14', 'Папір-Трейд', 'Товар'],
      ['НМ-00122', 'Папір Color Copy 300 SRA3, 125 арк', 'CC300SRA3', 'пач', '890,00', '6', 'Папір-Трейд', 'Товар'],
      ['НМ-00208', 'Плівка біла глянець 1,37', '', 'м.п.', '96,00', '38', 'Рулон Сервіс', 'Товар'],
      ['НМ-00311', 'Чашка біла 330 мл', '', 'шт', '62,00', '120', 'Сувенір Опт', 'Товар'],
      ['НМ-00002', 'Друк цифровий А3 4+0', '', 'послуга', '', '', '', 'Послуга'],
      ['НМ-00415', 'Коробка самозбірна', '', 'шт', '', '25', '', 'Товар'],
    ],
  },
  orders: {
    file: 'baf-zamovlennia.csv',
    rows: [
      ['Номер', 'Дата', 'Код контрагента', 'Контрагент', 'Сума', 'Оплачено', 'Стан', 'Спосіб оплати', 'Дата відвантаження', 'Менеджер'],
      ['ПФ-004218', '22.12.2026 11:20', '000001204', 'ФОП Гнатюк М. І.', '3400,00', '3400,00', 'У роботі', 'Безготівка', '30.12.2026 18:00', 'Приклад О.'],
      ['ПФ-004217', '22.12.2026 10:05', '000001205', 'Кравець Олег', '1250,00', '0,00', 'Новий', 'Готівка', '', 'Приклад О.'],
      ['ПФ-004102', '04.12.2026 15:40', '000001206', 'ТОВ «Приклад Плюс»', '12600,00', '12600,00', 'Закрито', 'Безготівка', '', 'Приклад О.'],
      ['ПФ-004087', '02.12.2026 12:30', '000001311', 'Кравець О. (візитки)', '480,00', '480,00', 'Закрито', 'Готівка', '', 'Приклад О.'],
      ['ПФ-003950', '14.11.2026 09:15', '000001999', 'Невідомий', '900,00', '900,00', 'Закрито', 'Готівка', '', ''],
      ['ПФ-003911', '10.11.2026 16:55', '000000001', 'Роздрібний покупець', '150,00', '150,00', 'Закрито', 'Готівка', '', ''],
    ],
  },
  lines: {
    file: 'baf-vyroby.csv',
    rows: [
      ['Номер замовлення', 'Дата', 'Номенклатура', 'Кількість', 'Од.', 'Ціна', 'Сума'],
      ['ПФ-004218', '22.12.2026', 'Листівки А6, крейдований 300 г/м², 4+4', '1000', 'шт', '2,40', '2400,00'],
      ['ПФ-004218', '22.12.2026', 'Візитки 90 × 50, 350 г/м², софт-тач', '200', 'шт', '5,00', '1000,00'],
      ['ПФ-004217', '22.12.2026', 'Наліпка кругла 50 мм', '500', 'шт', '2,50', '1250,00'],
      ['ПФ-004102', '04.12.2026', 'Каталог А4, 32 сторінки', '100', 'шт', '126,00', '12600,00'],
      ['ПФ-004087', '02.12.2026', 'Візитки 90 × 50, 300 г/м²', '200', 'шт', '2,40', '480,00'],
    ],
  },
}
