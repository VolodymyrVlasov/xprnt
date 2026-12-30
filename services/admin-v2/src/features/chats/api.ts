import { keepPreviousData, type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useCurrentUser } from '@/features/auth/authStore'
import { api } from '@/lib/api'
import { CHAT_CLIENTS, REAL_CHATS } from '@/lib/env'

import type { AiLogRow } from './aiTypes'
import type { Channel, ChannelSettings, ChatContext, ChatFile, ChatRow, ChatSettings, ChatTab, ChatView, ContactOption, ReachView, IncomingMessage, RoomMessage, RoomRow } from './types'

const enc = encodeURIComponent
const LIVE = 10_000 // stands in for the chats.message WebSocket

/** everything a new message changes: lists, counters of the tabs and the menu */
export const refreshChats = (qc: QueryClient) => Promise.all([qc.invalidateQueries({ queryKey: ['chats'] }), qc.invalidateQueries({ queryKey: ['nav-counters'] })])

export function useChatContext() {
  const user = useCurrentUser()
  return useQuery({ queryKey: ['chats', 'context', user.id], queryFn: ({ signal }) => api.get<ChatContext>('/chats/context', undefined, signal) })
}
export function useUnread() {
  const user = useCurrentUser()
  return useQuery({ queryKey: ['chats', 'unread', user.id], queryFn: ({ signal }) => api.get<Record<ChatTab, number>>('/chats/unread', undefined, signal), refetchInterval: LIVE })
}
export function useIncoming() {
  const user = useCurrentUser()
  return useQuery({ queryKey: ['chats', 'incoming', user.id], queryFn: ({ signal }) => api.get<IncomingMessage[]>('/chats/incoming', undefined, signal), refetchInterval: LIVE })
}

export type ClientFilter = 'all' | 'waiting' | 'mine'
export const useClientChats = (f: { tab: ClientFilter; channel: Channel | null; q: string }) =>
  useQuery({
    queryKey: ['chats', 'clients', f],
    queryFn: ({ signal }) => api.get<{ items: ChatRow[]; waiting: number }>('/chats', { tab: f.tab, channel: f.channel ?? undefined, q: f.q || undefined }, signal),
    placeholderData: keepPreviousData,
    refetchInterval: LIVE,
  })
export const useChat = (id: string | null) => useQuery({ queryKey: ['chats', 'one', id], queryFn: ({ signal }) => api.get<ChatView>(`/chats/${enc(id!)}`, undefined, signal), enabled: Boolean(id), refetchInterval: LIVE })
export const useContactSearch = (q: string) => useQuery({ queryKey: ['chats', 'contacts', q], queryFn: ({ signal }) => api.get<ContactOption[]>('/chats/contacts', { q: q || undefined }, signal), placeholderData: keepPreviousData })
export const useReach = (contactId: string | null) =>
  useQuery({ queryKey: ['chats', 'reach', contactId], queryFn: ({ signal }) => api.get<ReachView[]>('/chats/reach', { contactId: contactId! }, signal), enabled: Boolean(contactId) })

export interface Outgoing {
  channel: Channel
  text?: string
  templateId?: string
  ready?: string
  file?: ChatFile
}
function useWrite<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => void refreshChats(qc) })
}
export const useSend = (id: string) => useWrite((b: Outgoing) => api.post<ChatView>(`/chats/${enc(id)}/messages`, b))
/** the file is stored first, the message carries its id; the samples keep the name and the size */
export const uploadChatFile = REAL_CHATS
  ? (file: File) => {
      const body = new FormData()
      body.append('file', file)
      return api.post<ChatFile>('/chats/files', body)
    }
  : undefined
export const useAutoReply = (id: string) => useWrite((act: 'send' | 'hold') => api.post<ChatView>(`/chats/${enc(id)}/auto`, { act }))
export const useSaveRequisites = () => {
  const qc = useQueryClient()
  return useWrite(async (b: { companyId: string; values: Record<string, string> }) => {
    await api.put(`${CHAT_CLIENTS}/companies/${enc(b.companyId)}`, b.values)
    void qc.invalidateQueries({ queryKey: ['clients'] })
  })
}
export const useAiLog = () => useQuery({ queryKey: ['chats', 'ai-log'], queryFn: ({ signal }) => api.get<AiLogRow[]>('/chats/ai/log', undefined, signal) })
export const useStartChat = () => useWrite((b: Outgoing & { contactId: string; address: string }) => api.post<ChatView>('/chats', b))
export const usePatchChat = (id: string) => useWrite((b: { orderNumber?: string | null; assigneeId?: string; settled?: boolean }) => api.patch<ChatView>(`/chats/${enc(id)}`, b))
export const useLinkChat = (id: string) => useWrite((b: { contactId: string } | { contact: { name: string; phone: string } }) => api.post<ChatView>(`/chats/${enc(id)}/link`, b))
export const useUnlinkChannel = (id: string) => useWrite((b: { channel: Channel; address: string }) => api.post<ChatView>(`/chats/${enc(id)}/unlink`, b))
export const useReadChat = () => useWrite((id: string) => api.post(`/chats/${enc(id)}/read`))

export type RoomFilter = 'all' | 'mentions' | 'orders' | 'people'
export const useRooms = (tab: RoomFilter, q: string) =>
  useQuery({ queryKey: ['chats', 'rooms', tab, q], queryFn: ({ signal }) => api.get<RoomRow[]>('/chats/internal', { tab, q: q || undefined }, signal), placeholderData: keepPreviousData, refetchInterval: LIVE })
export const useRoom = (id: string | null) =>
  useQuery({ queryKey: ['chats', 'room', id], queryFn: ({ signal }) => api.get<{ title: string; messages: RoomMessage[] }>(`/chats/internal/${enc(id!)}/messages`, undefined, signal), enabled: Boolean(id), refetchInterval: LIVE })
export const useSayInRoom = (id: string) => useWrite((b: { text: string; file?: ChatFile }) => api.post(`/chats/internal/${enc(id)}/messages`, b))
export const useReadRoom = () => {
  const qc = useQueryClient()
  return useWrite(async (id: string) => {
    await api.post(`/chats/internal/${enc(id)}/read`)
    // a mention that has been read goes out of the bell too
    void qc.invalidateQueries({ queryKey: ['notifications'] })
  })
}
export const useNewRoom = () => useWrite((b: { memberIds: string[]; title?: string }) => api.post<{ id: string }>('/chats/internal', b))

export const useChatSettings = () => useQuery({ queryKey: ['chats', 'settings'], queryFn: ({ signal }) => api.get<ChatSettings>('/chats/settings', undefined, signal) })
export function useSaveChatSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (b: Partial<ChatSettings>) => api.put<ChatSettings>('/chats/settings', b),
    onSuccess: (s) => {
      qc.setQueryData(['chats', 'settings'], s)
      void refreshChats(qc)
      void qc.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}
export const useChannelAct = () => useWrite((b: { channel: Channel; act: 'connect' | 'disconnect' | 'check'; body?: { account: string; key: string; imap?: string; smtp?: string } }) => api.post<ChannelSettings>(`/chats/channels/${b.channel}/${b.act}`, b.body ?? {}))
