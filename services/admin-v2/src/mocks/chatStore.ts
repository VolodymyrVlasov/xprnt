/** Conversations and their settings: apart from the database, so its version does not change with them. */
import type { AiLogRow } from '@/features/chats/aiTypes'
import type { ChatSettings } from '@/features/chats/types'

import { seedChats, seedChatSettings, seedRooms, type StoredChat, type StoredRoom } from './data/chats'
import { db } from './db'

const KEY = 'xprnt-mock-chats'
const VERSION = 5
interface Stored {
  version: number
  chats: StoredChat[]
  rooms: StoredRoom[]
  /** user → room → the last message they have seen */
  roomRead: Record<string, Record<string, string>>
  settings: ChatSettings
  aiLog: AiLogRow[]
}
const seed = (): Stored => ({ version: VERSION, chats: seedChats(db.contacts), rooms: seedRooms(), roomRead: {}, settings: seedChatSettings(), aiLog: [] })
function load(): Stored {
  try {
    const was = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null
    if (was?.version === VERSION) {
      // a function added after the chats were stored
      was.settings.ai.features = { ...seedChatSettings().ai.features, ...was.settings.ai.features }
      was.settings.events = { ...seedChatSettings().events, ...was.settings.events }
      return was
    }
  } catch {
    // corrupted storage: start again
  }
  return seed()
}
let now = load()
export const chatStore = {
  /** change the returned object, then save() */
  get: () => now,
  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(now))
    } catch {
      console.warn('Mock chats are not saved: the storage is full')
    }
  },
  reset() {
    localStorage.removeItem(KEY)
    now = seed()
  },
}
