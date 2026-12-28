import { create } from 'zustand'

import { notImplemented } from '@/lib/notImplemented'

import type { Receipt } from './types'

type Printable = Pick<Receipt, 'id' | 'kind' | 'number' | 'amount'>
interface Offer {
  receipt: Printable
  /** cash to give back to the client */
  change: number
}

export const usePrintOffer = create<{ offer: Offer | null }>()(() => ({ offer: null }))

/** «Друкувати чек» after a receipt for cash: the window lives in the layout, so the form that has called it may close */
export const offerPrint = (receipt: Printable, change = 0) => usePrintOffer.setState({ offer: { receipt, change } })
export const closePrintOffer = () => usePrintOffer.setState({ offer: null })

/** prints a receipt on the 58 mm printer; the form itself comes with «Друковані форми» */
export function printReceipt(_id: string) {
  notImplemented('Друк чека 58 мм')
}
