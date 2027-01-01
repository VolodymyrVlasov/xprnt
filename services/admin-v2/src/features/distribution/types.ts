/** «Фінанси» → «Розподіл коштів»: contract of /finance (order-service, schemas/distribution.py). Money is in hryvnias. */
export interface PartnerAccount {
  id: string
  name: string
  /** false — the money is only written down: not in the total, not spent */
  inTotal: boolean
  isReserve: boolean
}
export interface Partner {
  id: string
  name: string
  /** of the free money, %; 100 together */
  share: number
  accounts: PartnerAccount[]
}
export type PayeeType = 'employee' | 'counterparty' | 'tax' | 'bank'
export interface Payee {
  id: string
  name: string
  type: PayeeType
  /** who usually pays */
  payerId: string | null
}
export interface FinanceSetup {
  partners: Partner[]
  payees: Payee[]
  /** payouts are rounded down to it */
  step: number
  defaultPayerId: string | null
  /** group of Telegram the text goes to */
  chatId: string
}

export type Category = 'salary' | 'tax' | 'rent' | 'loan' | 'purchase' | 'reserve_topup' | 'other'
export interface Loan {
  /** number of this payment */
  n: number
  /** null — it goes on until the debt is paid */
  total: number | null
  /** the whole debt or the whole goal, and what was left before this payment; null — only payments are counted */
  principal: number | null
  remaining: number | null
}
export interface Payment {
  id: string
  title: string
  /** 0 — shown, not counted */
  amount: number
  category: Category
  payeeId: string | null
  payerId: string | null
  accountId: string | null
  /** reserve_topup: where the money goes */
  targetAccountId: string | null
  paid: boolean
  loan: Loan | null
  note: string
  /** the obligation it comes from and its day, yyyy-MM-dd */
  obligationId: string | null
  due: string | null
}
export interface Payout {
  partnerId: string
  mode: 'auto' | 'fixed'
  /** of `fixed` */
  amount: number
}
export type Remainder = { kind: 'keep' | 'loan' | 'reserve'; /** loan */ paymentId: string | null; /** reserve: «відкладено на …» */ label: string }

export interface SnapshotAccount extends PartnerAccount {
  partnerId: string
  /** null — not entered yet */
  balance: number | null
}
export interface DistributionInput {
  /** yyyy-MM-dd */
  date: string
  partners: Array<Omit<Partner, 'accounts'>>
  accounts: SnapshotAccount[]
  payments: Payment[]
  payouts: Payout[]
  step: number
  defaultPayerId: string | null
  remainder: Remainder
}

/** `toPartnerId` — the money of another partner */
export interface Source {
  accountId: string
  amount: number
  toPartnerId: string | null
}
export interface Transfer {
  from: string
  to: string
  amount: number
  /** `toAccountId` — the payment goes from this very account */
  lines: Array<{ accountId: string; toAccountId: string | null; amount: number }>
}
export interface Result {
  total: number
  fixed: number
  free: number
  rest: number
  deficit: number
  payouts: Array<{ partnerId: string; amount: number; sources: Source[]; missing: number }>
  payments: Array<{ id: string; /** with the rest that went to the loan */ amount: number; payerId: string | null; sources: Source[]; missing: number; last: boolean; remaining: number | null }>
  transfers: Transfer[]
  internal: Array<{ partnerId: string; from: string; to: string; amount: number }>
  /** where the rest is */
  left: Array<{ accountId: string; amount: number }>
  after: Record<string, number>
  /** accounts below zero */
  minus: string[]
  /** when the money is not enough */
  reserve: { amount: number; covers: boolean } | null
  warnings: string[]
  /** with any of them nothing is saved */
  errors: string[]
}

export interface Distribution {
  id: string
  version: number
  input: DistributionInput
  result: Result
  author: string
  updatedAt: string
  sentAt: string | null
}
export interface DistributionRow {
  id: string
  date: string
  total: number
  payments: number
  payouts: number
  rest: number
  transfers: Array<{ from: string; to: string; amount: number }>
  author: string
  sentAt: string | null
}

export type Period = 'once' | 'week' | 'two_weeks' | 'month' | 'quarter'
export interface ObligationInput {
  title: string
  category: Category
  payeeId: string | null
  payerId: string | null
  accountId: string | null
  targetAccountId: string | null
  /** of one payment */
  amount: number
  period: Period
  /** day of the first payment, yyyy-MM-dd */
  start: string
  goal: {
    kind: 'none' | 'debt' | 'save'
    /** the whole debt or the sum to save; null — only payments are counted */
    sum: number | null
    /** paid or saved before it was entered here */
    done: number
    /** number of payments; null — not limited */
    count: number | null
    /** payments made before it was entered here */
    made: number
  }
  canSkip: boolean
  canReduce: boolean
  /** false — paused: new distributions do not take it */
  active: boolean
  note: string
}
export interface Obligation extends ObligationInput {
  id: string
  /** its row in the latest saved distribution that has it */
  last: { date: string; due: string; amount: number; loan: Loan | null; remaining: number | null } | null
}

/** groups of Telegram where the bot is */
export interface FinanceChats {
  connected: boolean
  groups: Array<{ id: string; name: string }>
}
