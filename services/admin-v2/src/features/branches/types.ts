/** Філії — places where orders are printed and handed out (specs/32-companies-branches.md). Mock contract. */
import type { BranchHours } from '@/features/production/types'

export interface Branch {
  id: string
  name: string
  city: string
  address: string
  phone: string
  /** number of the messengers */
  messengerPhone: string
  /** orders can be collected here */
  pickup: boolean
  /** orders are printed here; the plan of the workshop counts one place */
  workshop: boolean
  /** where the ready orders lie */
  shelf: string
  /** the only source of the working hours: the plan, the shifts and the ready time read them from the branch of the workshop */
  hours: BranchHours
}
