/** Demo contracts and versions of the offer: buyers are the demo clients; numbers, dates and terms are invented. */
import { buildSheet, DEFAULT_PAY, termValues } from '@/features/contracts/model'
import type { Addendum, Contract, PayTerms, Terms, TextSection } from '@/features/contracts/types'
import { formatDate } from '@/lib/format'
import type { Company, Contact, CompanyMember } from '@/types/clients'

import type { ContractBook } from '../contractStore'
import { SELLER_COMPANIES } from './artboard'
import { ADDENDUM_PREAMBLE, ADDENDUM_TITLE, addendumSections, CONTRACT_TITLE, contractSections, OFFER_TITLE, offerSections, PREAMBLE } from './contractTexts'

const [TOV, VLASOV, SMOLOV] = SELLER_COMPANIES.map((c) => c.id)
const NAME: Record<string, string> = { [TOV]: 'ТОВ «ПАПЕРОВИЙ ЛИС»', [VLASOV]: 'Фізична особа-підприємець Власов Володимир Євгенович', [SMOLOV]: 'Фізична особа-підприємець Смолов Павло Едуардович' }
const at = (day: string, time = '11:20') => new Date(`${day}T${time}:00`).toISOString()
const MANAGER = 'Ірина Кардаш'
const ADMIN = 'Володимир Власов'

/** texts of the contracts in the demo: the open places are filled with invented numbers, so that a contract can be sent */
const filled = (sections: TextSection[]): TextSection[] =>
  sections.map((s) => ({ ...s, clauses: s.clauses.map((c) => c.replace(/\[кількість\]/g, '10').replace(/\[розмір\]/g, '0,1 %')) }))
const OFFICE = { site: 'xprnt.example', branch_address: 'м. Київ, вул. Ярославська, 20/14', phone: '0800 332 042' }

interface Seed {
  number: string
  date: string
  buyer: string
  seller: string
  pay: Partial<PayTerms>
  limit: number
  until: string
  prolong?: boolean
  state: Contract['state']
  addendum?: { from: string; pay: Partial<PayTerms>; limit: number }
}
const SEEDS: Seed[] = [
  { number: '22/2026', date: '2026-11-24', buyer: 'ТОВ «Сінергія Мед»', seller: TOV, pay: { kind: 'sum', amount: 40_000 }, limit: 40_000, until: '2027-12-31', prolong: true, state: 'draft' },
  { number: '21/2026', date: '2026-11-02', buyer: 'ТОВ «Агро-Схід»', seller: TOV, pay: { kind: 'period', every: 'twoWeeks' }, limit: 80_000, until: '2027-12-31', prolong: true, state: 'signed' },
  { number: '20/2026', date: '2026-11-21', buyer: 'Студія «Лінія»', seller: SMOLOV, pay: { kind: 'parts', advance: 50 }, limit: 20_000, until: '2027-12-31', prolong: true, state: 'sent' },
  { number: '19/2026', date: '2026-11-18', buyer: 'ТОВ «Тепла хата»', seller: VLASOV, pay: { kind: 'deferral', days: 14 }, limit: 5000, until: '2027-12-31', prolong: true, state: 'signed' },
  { number: '14/2026', date: '2026-05-12', buyer: 'ГО «Відкрите місто»', seller: VLASOV, pay: { kind: 'period', every: 'month' }, limit: 50_000, until: '2026-12-31', state: 'signed' },
  { number: '08/2025', date: '2025-09-15', buyer: 'ТОВ «Кавова гільдія»', seller: TOV, pay: { kind: 'sum', amount: 30_000 }, limit: 40_000, until: '2026-12-31', prolong: true, state: 'signed', addendum: { from: '2026-03-01', pay: { kind: 'sum', amount: 40_000 }, limit: 60_000 } },
  { number: '05/2025', date: '2025-03-03', buyer: 'ТОВ «Будмаркет Захід»', seller: VLASOV, pay: { kind: 'deferral', days: 7 }, limit: 30_000, until: '2025-12-31', state: 'signed' },
]

export function seedContracts(m: { contacts: Contact[]; clientCompanies: Company[]; members: CompanyMember[] }): ContractBook {
  const contracts = SEEDS.flatMap((s): Contract[] => {
    const buyer = m.clientCompanies.find((c) => c.name === s.buyer)
    if (!buyer) return []
    const signer = m.contacts.find((c) => m.members.some((x) => x.company_id === buyer.id && x.is_main && x.contact_id === c.id))?.name ?? ''
    const terms: Terms = { pay: { ...DEFAULT_PAY, ...s.pay }, limit: s.limit, until: s.until }
    const values = {
      ...OFFICE,
      contract_no: s.number,
      contract_date: formatDate(s.date),
      seller: NAME[s.seller],
      buyer: `${buyer.name}, від імені якого діє ${signer}`,
      vat_text: s.seller === TOV ? 'з урахуванням ПДВ' : 'без ПДВ',
      seller_details: `Продавець: ${NAME[s.seller]}.`,
      buyer_details: `Покупець: ${buyer.name}, ЄДРПОУ ${buyer.code}, ${buyer.address}.`,
    }
    const signers: [string, string] = [s.seller === TOV ? '' : NAME[s.seller].replace('Фізична особа-підприємець ', ''), signer]
    const city = 'м. Київ'
    const addenda = (s.addendum ? [s.addendum] : []).map((a, i): Addendum => {
      const t: Terms = { ...terms, pay: { ...DEFAULT_PAY, ...a.pay }, limit: a.limit }
      return {
        id: `add-${i + 1}-${s.number.replace('/', '-')}`,
        number: i + 1,
        date: a.from,
        from: a.from,
        terms: t,
        state: 'signed',
        sent: { channel: 'paper', email: null, at: at(a.from) },
        signedAt: a.from,
        scan: { id: `scan-a${i + 1}`, name: `ugoda-${i + 1}.pdf`, size: 240_000 },
        frozen: buildSheet({ title: ADDENDUM_TITLE, preamble: ADDENDUM_PREAMBLE, sections: addendumSections(), values: { ...values, ...termValues(t, Boolean(s.prolong)), addendum_no: String(i + 1), from_date: formatDate(a.from) }, pay: t.pay, city, date: formatDate(a.from), signers }),
      }
    })
    const sent = s.state !== 'draft'
    return [
      {
        id: `ct-${s.number.replace('/', '-')}`,
        number: s.number,
        date: s.date,
        buyerId: buyer.id,
        buyerName: buyer.name,
        signer,
        sellerId: s.seller,
        templateId: 'sale',
        terms,
        prolong: Boolean(s.prolong),
        sections: null,
        end: null,
        addenda,
        files: [],
        managerName: MANAGER,
        state: s.state,
        sent: sent ? { channel: 'paper', email: null, at: at(s.date, '12:05') } : null,
        signedAt: s.state === 'signed' ? s.date : null,
        scan: s.state === 'signed' ? { id: `scan-${s.number}`, name: `dohovir-${s.number.replace('/', '-')}.pdf`, size: 480_000 } : null,
        frozen: sent ? buildSheet({ title: CONTRACT_TITLE, preamble: PREAMBLE, sections: filled(contractSections()), values: { ...values, ...termValues(terms, Boolean(s.prolong)) }, pay: terms.pay, city, date: formatDate(s.date), signers }) : null,
        history: [
          { id: `${s.number}-1`, at: at(s.date), author: MANAGER, text: 'Договір створено' },
          ...(sent ? [{ id: `${s.number}-2`, at: at(s.date, '12:05'), author: MANAGER, text: 'Договір: надіслано на підпис', sub: 'на папері' }] : []),
          ...(s.state === 'signed' ? [{ id: `${s.number}-3`, at: at(s.date, '16:40'), author: MANAGER, text: `Договір: підписано ${formatDate(s.date)}` }] : []),
          ...addenda.map((a) => ({ id: `${s.number}-a${a.number}`, at: at(a.from), author: MANAGER, text: `Додаткова угода № ${a.number}: підписано ${formatDate(a.from)}` })),
        ],
      },
    ]
  })
  // published texts of the demo have no open places: such clauses are left out
  const closed = offerSections()
    .map((s) => ({ ...s, clauses: s.clauses.filter((c) => !/\[|\{(email|sellers_details)\}|^Якщо виготовлення вже почато/.test(c)) }))
    .filter((s) => s.clauses.length)
  const version = (n: number, from: string, sections: TextSection[]) => ({
    version: n,
    from,
    title: OFFER_TITLE,
    sections,
    sheet: buildSheet({ title: OFFER_TITLE, sections, values: { ...OFFICE, sellers: 'ФОП Власов Володимир Євгенович і ФОП Смолов Павло Едуардович', offer_date: formatDate(from) } }),
    publishedBy: ADMIN,
    publishedAt: at(from, '10:00'),
    reviewedBy: 'приклад',
  })
  return {
    contracts,
    templates: [
      { id: 'sale', kind: 'contract', name: 'Договір купівлі-продажу', title: CONTRACT_TITLE, sections: filled(contractSections()), updatedAt: at('2026-11-24') },
      { id: 'addendum', kind: 'addendum', name: 'Додаткова угода', title: ADDENDUM_TITLE, sections: addendumSections(), updatedAt: at('2026-11-24') },
    ],
    settings: { offerSellers: [VLASOV, SMOLOV], site: OFFICE.site, email: 'office@xprnt.example', consent: true, defaults: { pay: DEFAULT_PAY, limit: 30_000, prolong: true }, remindDays: 60 },
    versions: [version(3, '2026-10-01', closed), version(2, '2026-06-12', closed.slice(0, -1))],
    draft: { version: 4, title: OFFER_TITLE, sections: offerSections(), updatedAt: at('2026-11-24') },
  }
}
