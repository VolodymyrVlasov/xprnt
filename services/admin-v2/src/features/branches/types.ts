/** Філії — places where orders are printed and handed out (specs/32-companies-branches.md). Mock contract. */
import type { BranchHours } from '@/features/production/types'

export interface Branch {
  id: string
  name: string
  city: string
  address: string
  /** what is written at the entrance; the client reads it after the address */
  sign?: string
  /** link to the map */
  map?: string
  phone: string
  /** number of the messengers */
  messengerPhone: string
  /** orders can be collected here */
  pickup: boolean
  /** orders are printed here: the branch has a plan, a queue and machines of its own */
  workshop: boolean
  /** where the ready orders lie */
  shelf: string
  /** the only source of the working hours: the plan, the shifts and the ready time read them from here */
  hours: BranchHours
  /** «Перевезення з інших філій», hours: added to the ready time when another branch makes the order */
  transferHours: number
}

/** GET /branches: how much is bound to the branch now */
export interface BranchRow extends Branch {
  employees: number
  equipment: number
}
