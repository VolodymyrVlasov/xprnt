/**
 * New-order simulation (stands in for the `orders.created` WebSocket event):
 * every ~45 s, only while the tab is visible, the mock DB gets a new W- order without a manager.
 * The journal polls GET /orders/?group=new and highlights it.
 */
import { createSiteOrder } from './handlers/orders'

const INTERVAL_MS = 45_000

export function startNewOrderSimulation() {
  let last = Date.now()
  window.setInterval(() => {
    if (document.visibilityState !== 'visible') {
      last = Date.now()
      return
    }
    if (Date.now() - last >= INTERVAL_MS) {
      last = Date.now()
      createSiteOrder()
    }
  }, 5_000)
}
