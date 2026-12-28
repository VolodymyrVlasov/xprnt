/**
 * Contracts with clients and the public offer (docs/admin-design/specs/43-contracts-offer.md).
 * Mock contract, camelCase, ours until the backend has one. Dates are yyyy-MM-dd.
 */
export type PayKind = 'prepay' | 'deferral' | 'period' | 'sum' | 'parts'

/** the fields that a kind does not use keep their last value: the form comes back to them */
export interface PayTerms {
  kind: PayKind
  /** calendar days after the goods are received (deferral), working days after the invoice (period, sum) */
  days: number
  every: 'month' | 'twoWeeks'
  /** one invoice when the unpaid orders reach this sum */
  amount: number
  /** % paid before the order starts */
  advance: number
}

/** what an addendum may change */
export interface Terms {
  pay: PayTerms
  /** the largest debt, ₴ */
  limit: number
  until: string
}

export interface TextSection {
  id: string
  title: string
  /** `{var}` is filled by the system, `[…]` is a place nobody has decided yet */
  clauses: string[]
}

/** `gap` — not filled, `var` — a variable without a value (text of a template) */
export type Piece = { kind: 'text' | 'gap' | 'var'; text: string }
/** text with everything filled in, numbered by its order */
export interface Sheet {
  title: Piece[]
  city: string | null
  date: string | null
  preamble: Piece[]
  sections: Array<{ title: string; clauses: Piece[][] }>
  /** names under the lines for signatures; null — the offer is not signed */
  signers: [string, string] | null
}

export type StoredState = 'draft' | 'sent' | 'signed'
/** `soon` — signed, ends in a while and is not prolonged by itself; `ended` follows from the dates */
export type ContractState = StoredState | 'soon' | 'ended'
export type SendChannel = 'edo' | 'email' | 'paper'

export interface Sent {
  channel: SendChannel
  email: string | null
  at: string
}
export interface ContractFile {
  id: string
  name: string
  size: number
}
export interface ContractEvent {
  id: string
  at: string
  author: string
  text: string
  sub?: string
}

/** the part a contract and an addendum share: one way to be signed */
export interface Signable {
  state: StoredState
  sent: Sent | null
  signedAt: string | null
  scan: ContractFile | null
  /** the text as it was sent; null in a draft */
  frozen: Sheet | null
}

export interface Addendum extends Signable {
  id: string
  number: number
  date: string
  /** the terms are valid from this day, but not before it is signed */
  from: string
  terms: Terms
}

export type EndReason = 'expired' | 'agreed' | 'debt' | 'new'

export interface Contract extends Signable {
  id: string
  /** «22/2026»: one numbering for all own companies */
  number: string
  date: string
  buyerId: string
  buyerName: string
  /** who signs for the buyer */
  signer: string
  sellerId: string
  templateId: string
  terms: Terms
  prolong: boolean
  /** own text of this contract; null — the text of the template */
  sections: TextSection[] | null
  end: { date: string; reason: EndReason } | null
  addenda: Addendum[]
  files: ContractFile[]
  managerName: string
  history: ContractEvent[]
}

export interface ContractRow {
  id: string
  number: string
  date: string
  buyerId: string
  buyerName: string
  contactName: string | null
  sellerId: string
  sellerName: string
  /** valid today, with the signed addenda */
  terms: Terms
  prolong: boolean
  debt: number
  over: boolean
  state: ContractState
  managerName: string
}

export interface Problem {
  kind: 'seller' | 'buyer' | 'office' | 'places' | 'words'
  text: string
}

export interface Settlement {
  /** number of the order or the super-order */
  number: string
  merged: boolean
  text: string
  due: number
}

export interface AddendumView extends Addendum {
  sheet: Sheet
  problems: Problem[]
}
export interface ContractView extends ContractRow {
  buyerKind: 'companies' | 'contacts'
  buyerEmail: string | null
  /** people of the buyer who may sign */
  signers: string[]
  signer: string
  templateId: string
  /** as they are in the text of the contract, without the addenda */
  ownTerms: Terms
  ownText: boolean
  sheet: Sheet
  problems: Problem[]
  sent: Sent | null
  signedAt: string | null
  scan: ContractFile | null
  end: Contract['end']
  addenda: AddendumView[]
  files: ContractFile[]
  settlements: Settlement[]
}

export interface ContractBuyer {
  id: string
  kind: 'companies' | 'contacts'
  name: string
  sub: string
  /** offered first for this buyer */
  sellerId: string
  /** a contract that has not ended: there cannot be a second one */
  contract: { id: string; number: string } | null
}

export interface ContractDraft {
  buyerId: string
  sellerId: string
  templateId: string
  terms: Terms
  prolong: boolean
}
export interface ContractPatch extends Partial<ContractDraft> {
  number?: string
  date?: string
  signer?: string
  sections?: TextSection[] | null
}

export interface ContractTemplate {
  id: string
  kind: 'contract' | 'addendum'
  name: string
  title: string
  sections: TextSection[]
  updatedAt: string
}
export interface ContractTemplateRow extends Pick<ContractTemplate, 'id' | 'kind' | 'name' | 'updatedAt'> {
  /** contracts or addenda made from it */
  used: number
}

export interface ContractSettings {
  /** own companies on whose behalf the offer is */
  offerSellers: string[]
  site: string
  email: string
  /** the buyer ticks the consent before the payment on the site */
  consent: boolean
  defaults: { pay: PayTerms; limit: number; prolong: boolean }
  /** a contract that is not prolonged turns yellow this many days before its end */
  remindDays: number
}

// ---------------------------------------------------------------- public offer

export interface OfferVersion {
  version: number
  from: string
  title: string
  sections: TextSection[]
  sheet: Sheet
  publishedBy: string
  publishedAt: string
  reviewedBy: string
}
export interface OfferDraft {
  version: number
  title: string
  sections: TextSection[]
  updatedAt: string | null
}
export type OfferState = 'draft' | 'planned' | 'valid' | 'old'
export interface OfferRow {
  version: number
  from: string | null
  to: string | null
  state: OfferState
  publishedBy: string | null
  reviewedBy: string | null
  /** orders made under it */
  orders: number | null
}

/** a text open in the editor: the offer, a template or one contract */
export interface TextView {
  title: string
  sections: TextSection[]
  sheet: Sheet
  problems: Problem[]
  /** the offer: the valid version, to compare with */
  before: { version: number; sections: TextSection[] } | null
}

export type AcceptWay = 'site' | 'bank' | 'link' | 'office'
export interface OfferAcceptance {
  version: number
  at: string
  way: AcceptWay
  orderNumber: string
}
