import { analyticsHandlers } from './analytics'
import { authHandlers } from './auth'
import { catalogHandlers } from './catalog'
import { clientsHandlers } from './clients'
import { orderHandlers } from './orders'
import { productionHandlers } from './production'
import { systemHandlers } from './system'
import { userHandlers } from './users'

/**
 * To switch one endpoint to the real order-service, delete (or comment out) its handler here:
 * unhandled requests bypass MSW and go through the Vite proxy (/api → VITE_API_TARGET).
 */
export const handlers = [
  ...authHandlers,
  ...userHandlers,
  ...analyticsHandlers,
  ...productionHandlers,
  ...orderHandlers,
  ...catalogHandlers,
  ...clientsHandlers,
  ...systemHandlers,
]
