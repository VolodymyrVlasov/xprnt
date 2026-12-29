/**
 * Modules (Система → Модулі, docs/admin-design/specs/46-modules.md). A module connects the program with a service and adds
 * its buttons to its sections. `type` decides what a module can do: a new service of a known type is one more object of
 * this type, the screens do not change. Mock contract, ours until there is a backend.
 */
import type { Channel } from '@/features/chats/types'
import type { AskAnswer } from '@/features/help/types'
import type { BankId } from '@/features/money/types'

import type { FileProgram } from './types'

/** off — switched off; none — nothing is connected; silent — at least one connection answers with an error */
export type ModuleState = 'works' | 'none' | 'silent' | 'off'
export interface Place {
  section: string
  adds: string
}
interface ModuleBase {
  id: string
  name: string
  state: ModuleState
  enabled: boolean
  checkedAt: string | null
  /** where the module works */
  places: Place[]
}

export interface PaymentModule extends ModuleBase {
  type: 'payment'
  method: 'liqpay' | 'monopay' | 'card'
  /** auto — the service tells about the payment, manual — a person confirms it */
  confirm: 'auto' | 'manual'
}
export interface FiscalModule extends ModuleBase {
  type: 'fiscal'
}
export interface BankFeedModule extends ModuleBase {
  type: 'bankFeed'
  bank: BankId
}
export interface DeliveryModule extends ModuleBase {
  type: 'delivery'
}
export interface ChannelModule extends ModuleBase {
  type: 'channel'
  channel: Channel | 'sms'
}
export interface DocumentsModule extends ModuleBase {
  type: 'documents'
}
export interface AiModule extends ModuleBase {
  type: 'ai'
}
export interface FileModule extends ModuleBase {
  type: 'file'
  program: FileProgram
}
export interface ImportModule extends ModuleBase {
  type: 'import'
}
export interface SignInModule extends ModuleBase {
  type: 'signIn'
}
export type SystemModule = PaymentModule | FiscalModule | BankFeedModule | DeliveryModule | ChannelModule | DocumentsModule | AiModule | FileModule | ImportModule | SignInModule
export type ModuleType = SystemModule['type']

export interface CheckResult {
  ok: boolean
  text: string
}
/** what happens when the module is switched off */
export interface ModuleImpact {
  hides: string[]
  keeps: string[]
  /** open cases that will stop */
  waiting: { count: number; text: string } | null
  /** why it may not be switched off now */
  blocked: string | null
}

type Ref = { order: string; companyId: string }
/**
 * Functions of every type. They run on the server, next to the keys: the admin gets only `SystemModule` and asks its own
 * API. The backend repeats this table with Protocol classes; here `check` and `impact` are answered by mocks/moduleStore.ts.
 */
export interface ModuleFunctions {
  payment: {
    /** `url` — link for the client; null — the terminal, a person takes the money */
    start(o: Ref, amount: number): Promise<{ paymentId: string; url: string | null }>
    status(paymentId: string): Promise<'waiting' | 'paid' | 'failed'>
    refund(paymentId: string, amount: number): Promise<void>
  }
  fiscal: {
    openShift(companyId: string, branchId: string): Promise<{ shiftId: string }>
    closeShift(shiftId: string): Promise<void>
    fiscalize(o: Ref, method: string, amount: number): Promise<{ number: string }>
    refund(receiptNumber: string, amount: number): Promise<{ number: string }>
  }
  bankFeed: {
    accounts(companyId: string): Promise<{ iban: string; balance: number }[]>
    operations(companyId: string, from: string): Promise<{ externalId: string; amount: number; purpose: string; at: string }[]>
  }
  delivery: {
    quote(o: Ref): Promise<{ cost: number; eta: string }>
    create(o: Ref): Promise<{ ttn: string }>
    update(ttn: string, o: Ref): Promise<void>
    remove(ttn: string): Promise<void>
    track(ttn: string): Promise<{ state: string; at: string }>
  }
  channel: {
    send(to: string, text: string, fileId?: string): Promise<{ messageId: string }>
    /** a message of the client that the service has sent to us */
    receive(payload: unknown): Promise<{ from: string; text: string; at: string }>
  }
  documents: {
    send(companyId: string, documentId: string, buyerCode: string): Promise<{ externalId: string }>
    status(externalId: string): Promise<'sent' | 'signed' | 'rejected'>
  }
  ai: {
    answer(conversationId: string): Promise<{ text: string }>
    recognize(fileId: string): Promise<unknown>
    /** a question about the program; the knowledge is the help and the published processes, nothing else */
    help(question: string, page: string): Promise<AskAnswer>
  }
  file: {
    process(fileId: string, values: Record<string, unknown>): Promise<{ fileId: string | null; report: unknown }>
  }
  import: {
    read(fileId: string): Promise<{ rows: number; problems: number }>
    transfer(fileId: string): Promise<void>
  }
  signIn: {
    authUrl(): Promise<string>
    user(code: string): Promise<{ email: string }>
  }
}
/** a module on the server */
export type ServerModule<T extends ModuleType = ModuleType> = Extract<SystemModule, { type: T }> &
  ModuleFunctions[T] & {
    check(): Promise<CheckResult>
    impact(): Promise<ModuleImpact>
  }

/** ids of the modules the other sections ask about */
export type ServiceModuleId = 'kasa' | 'liqpay' | 'monopay' | 'terminal' | 'privat' | 'mono' | 'np' | Channel | 'sms' | 'edo' | 'ai' | 'baf' | 'google'
/** what a section may ask: a module, or one function of the AI module */
export type Ability = ServiceModuleId | 'ai.invoices' | 'ai.help'

/** keys that belong to the whole program or to a company; a key itself never comes back, only its end */
export interface ModuleKeys {
  sms: { sender: string; keyEnd: string }
  google: { clientId: string; keyEnd: string }
  ai: { keyEnd: string }
  /** company id → end of the token */
  edo: Record<string, string>
}

export const GROUPS: { title: string; types: ModuleType[] }[] = [
  { title: 'Гроші', types: ['fiscal', 'payment', 'bankFeed'] },
  { title: 'Доставка', types: ['delivery'] },
  { title: 'Звʼязок', types: ['channel'] },
  { title: 'Документи', types: ['documents'] },
  { title: 'ШІ', types: ['ai'] },
  { title: 'Макети', types: ['file'] },
  { title: 'Дані', types: ['import'] },
  { title: 'Вхід', types: ['signIn'] },
]
export const MODULE_STATE: Record<ModuleState, { label: string; className: string }> = {
  works: { label: 'Працює', className: 'bg-success-soft text-success' },
  silent: { label: 'Не відповідає', className: 'bg-destructive/10 text-destructive' },
  none: { label: 'Не підключено', className: 'bg-muted text-muted-foreground' },
  off: { label: 'Вимкнено', className: 'bg-muted text-muted-foreground' },
}
export const modulePath = (id: ServiceModuleId | string) => `/system/modules/${encodeURIComponent(id)}`
/** ways of payment that belong to a module; cash and a transfer are always there */
export const PAY_MODULE: Partial<Record<'cash' | 'card' | 'liqpay' | 'monopay' | 'bank', ServiceModuleId>> = { card: 'terminal', liqpay: 'liqpay', monopay: 'monopay' }
