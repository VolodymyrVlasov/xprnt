/** AI in «Чати» (specs/10-notif.md, «ШІ»). The server calls the model; the screens get only its answers. Mock contract, to be confirmed with the backend. */
import type { OrderItem } from '@/components/order/types'

export type ChatFlag = 'complaint' | 'urgent'
/** typical questions: their answers are in the system, nothing is made up */
export type AiTopic = 'status' | 'ttn' | 'hours' | 'layout'
export type AiFeature = 'draft' | 'summary' | 'order' | 'check' | 'requisites' | 'flags' | 'invoices' | 'help'
/** the model is a replaceable module: a cloud one or one on the office server */
export type AiModel = 'haiku' | 'local'

export interface AiSettings {
  features: Record<AiFeature, boolean>
  auto: {
    on: boolean
    /** how long the manager may be silent in working hours; outside them the answer goes at once */
    minutes: number
    topics: Record<AiTopic, boolean>
  }
  tone: string
  model: AiModel
  /** address of the local model */
  server: string
}

export interface AiDraft {
  /** the first one is shown, the rest are other variants */
  variants: string[]
  /** will be sent by itself at this moment; null = only a proposal */
  sendAt: string | null
}
export interface AiPoint {
  text: string
  messageId: string
}
export interface AiSummary {
  wants: AiPoint[]
  agreed: AiPoint[]
  open: AiPoint[]
}
/** An order read from the conversation. The line is made and priced by the calculator, not by the model. */
export interface AiOrder {
  item: OrderItem
  /** pieces the client asked for; the calculator may round them up to whole sheets */
  asked: number
  known: { label: string; value: string; messageId: string | null }[]
  missing: string[]
  /** a message that asks for what is missing */
  question: string
}
export interface AiRequisites {
  companyId: string
  company: string
  fields: { key: 'name' | 'code' | 'iban' | 'address'; label: string; was: string | null; value: string }[]
}
export interface AiView {
  draft: AiDraft | null
  summary: AiSummary | null
  order: AiOrder | null
  /** message with a file → what was read from it and differs from the card of the company */
  requisites: Record<string, AiRequisites>
}

/** What the client said about the order. Only a contradiction stops the form: what was never discussed is not a mistake. */
export type AiFact = { messageId: string } & ({ kind: 'qty'; item: string; value: number } | { kind: 'deadline'; value: string } | { kind: 'delivery'; value: 'np' | 'pickup' | 'taxi' })
export interface FormDiff {
  label: string
  said: string
  form: string
  messageId: string
}
export type FormResult<C> = { sent: true; chat: C } | { sent: false; diffs: FormDiff[] }

export interface AiLogRow {
  id: string
  at: string
  chatId: string
  client: string
  /** an automatic answer, or a form sent in spite of the check */
  kind: 'auto' | 'forced'
  text: string
  author: string | null
}
