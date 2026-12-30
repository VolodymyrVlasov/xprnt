/** «Чати» (specs/10-notif.md): conversations with clients from every channel and the internal ones. Mock contract, to be confirmed with the backend. */
import type { OrderStatus, Role } from '@/types'
import type { NotifType } from '@/types/notifications'

import type { AiSettings, AiView, ChatFlag } from './aiTypes'

export type Channel = 'telegram' | 'whatsapp' | 'viber' | 'instagram' | 'email'
export type ChatTab = 'clients' | 'internal'

/**
 * What the channel lets us send now: free text, a paid message, an approved template only,
 * free text written by a person (Instagram, days 2–7) or nothing.
 */
export type ReplyMode = 'free' | 'paid' | 'template' | 'human' | 'closed'
export interface ReplyState {
  mode: ReplyMode
  /** the end of the current window; null = no limit or already closed */
  until: string | null
  reason: 'expired' | 'neverWrote' | 'notSubscribed' | 'channelOff' | null
}

export interface ChatIdentity {
  channel: Channel
  /** phone, @nickname or mailbox */
  address: string
}
export interface IdentityView extends ChatIdentity {
  reply: ReplyState
}
export interface ReachView extends IdentityView {
  /** the last message in this channel, theirs or ours */
  lastAt: string | null
}

export interface ChatFile {
  name: string
  size: number
  /** small picture of an image, made by the server */
  preview?: string
  /** the stored file */
  id?: string
  url?: string
}
export interface ChatMessage {
  id: string
  channel: Channel
  direction: 'in' | 'out' | 'system'
  text: string
  file?: ChatFile
  at: string
  /** who answered; null for the client and the auto reply */
  author: string | null
  auto?: boolean
  read?: boolean
  /** order the conversation was about when it was sent */
  orderNumber?: string | null
  /** the AI answered a typical question by itself */
  ai?: boolean
  /** the channel has not answered: nobody knows whether the client has it */
  unknown?: boolean
  /** on its way now */
  sending?: boolean
  /** the order sent for confirmation: its text has prices */
  confirm?: boolean
}

export interface ChatRow {
  id: string
  /** null = nobody has linked the person yet */
  contactId: string | null
  name: string
  company: string | null
  channel: Channel
  address: string
  orderNumber: string | null
  lastText: string
  lastAt: string
  lastMine: boolean
  unread: number
  waiting: boolean
  /** waits longer than the norm */
  late: boolean
  flag: ChatFlag | null
}
export interface ChatOrder {
  number: string
  status: OrderStatus
  summary: string
  /** null for a role that does not see prices */
  total: string | null
  finishAt: string | null
}
export interface ContactOption {
  id: string
  name: string
  company: string | null
  phone: string | null
}
export interface ContactMatch extends ContactOption {
  reason: string
}
export interface ChatView extends ChatRow {
  identities: IdentityView[]
  messages: ChatMessage[]
  orders: ChatOrder[]
  assigneeId: string | null
  matches: ContactMatch[]
  duplicate: ContactOption | null
  canReply: boolean
  ai: AiView
}
export interface ChatPerson {
  id: string
  name: string
  role: Role
}

export type RoomKind = 'order' | 'group' | 'direct'
export interface RoomRow {
  id: string
  kind: RoomKind
  title: string
  /** customer of an order */
  sub: string | null
  lastText: string
  lastAt: string
  unread: number
  mentioned: boolean
  orderNumber: string | null
}
export interface RoomMessage {
  id: string
  kind: 'message' | 'system'
  author: string
  role: string | null
  text: string
  file?: ChatFile
  at: string
}

export interface ChannelSettings {
  channel: Channel
  account: string
  connected: boolean
  enabled: boolean
  checkedAt: string | null
  /** from the server: false — the program cannot work with this channel yet; absent in the samples */
  supported?: boolean
  /** servers of a mailbox, when they are not of a well-known mail */
  imap?: string
  smtp?: string
}
export type ClientAccess = 'none' | 'read' | 'reply'
export interface RoleAccess {
  clients: ClientAccess
  scope: 'all' | 'own'
  first: ChatTab
}
export type ChatEvent = Exclude<NotifType, never> | 'client_message' | 'colleague_message'
export type EventMatrix = Record<ChatEvent, Record<Role, boolean>>
export interface ReplyTemplate {
  id: string
  name: string
  /** {client}, {order}, {sum}, {ready} are filled in when it is used */
  text: string
  /** state of the approval by Meta; null = only a ready reply */
  whatsapp: 'approved' | 'review' | null
}
export interface ChatSettings {
  channels: ChannelSettings[]
  access: Record<Role, RoleAccess>
  /** a conversation with an open order goes to its manager */
  byOrder: boolean
  defaultAssigneeId: string
  slaMinutes: number
  events: EventMatrix
  auto: { on: boolean; text: string }
  templates: ReplyTemplate[]
  ai: AiSettings
}
/** what every employee gets */
export interface ChatContext {
  access: RoleAccess
  channels: Channel[]
  templates: ReplyTemplate[]
  people: ChatPerson[]
  slaMinutes: number
}
export interface IncomingMessage {
  key: string
  tab: ChatTab
  id: string
  title: string
  text: string
  sub: string
}
