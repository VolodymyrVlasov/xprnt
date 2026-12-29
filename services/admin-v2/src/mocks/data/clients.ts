import type { ClientCompany, Order } from '@/types'
import type { Company, CompanyMember, Contact, ContactPoint, Contract, DeliveryAddress } from '@/types/clients'

/**
 * Contacts + companies + memberships (specs/15-clients) derived from the journal clients:
 * a company client → company (same id, so orders still resolve) + its contacts; a private person →
 * a contact only (same id). Extra links from the artboards: Софія Лисенко is also «ФОП Лисенко С. О.»;
 * some contacts work in two companies («+N»); one contact is a possible duplicate (for merging).
 */
export function buildClientModel(clients: ClientCompany[], orders: Order[]) {
  const contacts: Contact[] = []
  const companies: Company[] = []
  const members: CompanyMember[] = []

  const ordersOf = (id: string) => orders.filter((o) => o.customer_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at))
  const addressOf = (os: Order[]): DeliveryAddress[] => {
    const seen = new Set<string>()
    const out: DeliveryAddress[] = []
    for (const o of os) {
      const d = o.delivery
      const label = d.type === 'np' ? `НП ${d.city}, ${d.point}` : d.type === 'pickup' ? `Самовивіз · ${d.point}` : `Таксі · ${d.point}`
      if (seen.has(label) || out.length >= 3) continue
      seen.add(label)
      out.push({ id: `addr-${out.length}-${o.id.slice(0, 6)}`, label, type: d.type, isDefault: out.length === 0 })
    }
    return out
  }
  const hash = (x: string) => [...x].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7) >>> 0
  const points = (c: ClientCompany['contacts'][number]): ContactPoint[] => {
    const h = hash(c.name)
    // seeded values are «Viber» / «Telegram»; generated contacts get deterministic messengers
    const own = c.messengers.map((m) => m.toLowerCase())
    const ms = own.length ? own : [h % 5 < 3 && 'viber', h % 7 < 3 && 'telegram', h % 4 === 0 && 'whatsapp'].filter((x): x is string => Boolean(x))
    return [
      ...(c.phone ? [{ kind: 'phone' as const, value: c.phone }] : []),
      ...(c.email ? [{ kind: 'email' as const, value: c.email }] : []),
      ...ms.filter((m) => m === 'viber' || m === 'telegram' || m === 'whatsapp').map((m) => ({ kind: m as ContactPoint['kind'], value: c.phone ?? '' })),
    ]
  }
  /** mutual settlements of a private person: mostly 0, some debt (−) or prepayment (+) */
  const personBalance = (name: string) => {
    const h = hash(name) % 9
    return h === 0 ? -((hash(name) % 40) + 5) * 100 : h === 1 ? ((hash(name) % 15) + 2) * 100 : 0
  }
  const offer = (id: string, since: string): Contract => ({ id: `offer-${id}`, type: 'offer', number: 'Публічна оферта', date: since, terms: 'передоплата 100 %', limit: 0 })

  for (const cl of clients) {
    const os = ordersOf(cl.id)
    const last = os[0]
    const stats = { ordersCount: cl.orders_count || os.length, ordersSum: cl.orders_sum || os.reduce((s, o) => s + Number(o.total_price), 0), lastOrderAt: last?.created_at ?? null, managerName: last?.manager_name ?? null }
    if (cl.kind === 'person') {
      const c0 = cl.contacts[0]
      contacts.push({
        id: cl.id,
        name: cl.name,
        points: c0 ? points(c0) : [],
        addresses: addressOf(os),
        balance: personBalance(cl.name),
        ...stats,
        since: cl.since,
        note: '',
        duplicateOf: null,
        contract: offer(cl.id, cl.since),
      })
      continue
    }
    companies.push({
      id: cl.id,
      name: cl.name,
      code: cl.edrpou,
      iban: cl.iban,
      bank: cl.iban ? 'АТ КБ «ПриватБанк»' : null,
      vat: cl.vat === 'Платник ПДВ',
      // a guess for the demo: sole traders on the single tax, payers of VAT on the general system
      tax: cl.name.startsWith('ФОП') ? 'single' : cl.vat === 'Платник ПДВ' ? 'general' : null,
      edo: false,
      address: cl.address,
      addresses: addressOf(os),
      balance: cl.contract ? -cl.contract.debt : 0,
      ...stats,
      since: cl.since,
      duplicateOf: null,
      contract: cl.contract
        ? { id: `contract-${cl.id}`, type: 'standard', number: cl.contract.number, date: cl.since, terms: cl.contract.terms, limit: cl.contract.limit, billing: cl.contract.billing }
        : null,
    })
    cl.contacts.forEach((c, i) => {
      contacts.push({
        id: c.id,
        name: c.name,
        points: points(c),
        addresses: i === 0 ? addressOf(os) : [],
        balance: 0,
        ...(i === 0 ? stats : { ordersCount: 0, ordersSum: 0, lastOrderAt: null, managerName: stats.managerName }),
        since: cl.since,
        note: '',
        duplicateOf: null,
        contract: offer(c.id, cl.since),
      })
      members.push({ contactId: c.id, companyId: cl.id, role: i === 0 ? 'контактна особа' : 'бухгалтер', isMain: true, since: cl.since, until: null })
    })
  }

  // a contact in two companies (the second one is not main) — every 6th company
  companies.forEach((co, i) => {
    if (i % 6 !== 3 || i + 1 >= companies.length) return
    const m = members.find((x) => x.companyId === co.id)
    const next = companies[i + 1]
    if (m && !members.some((x) => x.contactId === m.contactId && x.companyId === next.id))
      members.push({ contactId: m.contactId, companyId: next.id, role: 'бухгалтер', isMain: false, since: next.since, until: null })
  })

  // Софія Лисенко: ГО «Відкрите місто» (main) + own ФОП (Order-New-Mega)
  const sofia = contacts.find((c) => c.name === 'Софія Лисенко')
  if (sofia) {
    const fop: Company = {
      ...companies[0],
      id: 'co-fop-lysenko',
      name: 'ФОП Лисенко С. О.',
      code: '2934017785',
      iban: 'UA51 3052 9900 0002 6001 0145 7721',
      vat: false,
      tax: 'single',
      edo: false,
      address: 'Київ, вул. Січових Стрільців, 12',
      addresses: [],
      balance: 0,
      ordersCount: 2,
      ordersSum: 3460,
      contract: null,
      duplicateOf: null,
    }
    companies.push(fop)
    members.push({ contactId: sofia.id, companyId: fop.id, role: 'власник', isMain: false, since: '2025-03-01', until: null })
    const go = companies.find((c) => c.name === 'ГО «Відкрите місто»')
    if (go) go.edo = true
    // possible duplicate: the same phone, name written the other way round
    contacts.push({
      ...sofia,
      id: 'ct-dup-lysenko',
      name: 'Лисенко Софія',
      addresses: [],
      ordersCount: 1,
      ordersSum: 620,
      lastOrderAt: '2026-10-02T10:15:00.000Z',
      duplicateOf: sofia.id,
      contract: null,
    })
  }

  // created by the system (bank import) — no contact yet (red «Немає контакту»)
  companies.push({
    ...companies[0],
    id: 'co-bank-import-1',
    name: 'ТОВ «Укрпромпостач»',
    fullName: 'Товариство з обмеженою відповідальністю «Укрпромпостач»',
    code: '40512783',
    source: 'Імпорт банку',
    edo: false,
    balance: 2400,
    ordersCount: 0,
    ordersSum: 0,
    lastOrderAt: null,
    contract: null,
    addresses: [],
    duplicateOf: null,
  })

  return { contacts, companies, members }
}
