import { analyticsHandlers } from './analytics'
import { authHandlers } from './auth'
import { catalogHandlers } from './catalog'
import { chatHandlers } from './chats'
import { bafHandlers } from './baf'
import { branchHandlers, companyHandlers } from './companies'
import { clientsHandlers } from './clients'
import { designHandlers } from './designs'
import { employeeHandlers } from './employees'
import { equipmentHandlers } from './equipment'
import { financeHandlers } from './finance'
import { fundHandlers } from './fund'
import { helpHandlers } from './help'
import { garmentHandlers } from './garments'
import { moduleHandlers } from './modules'
import { mergedHandlers } from './merged'
import { moneyHandlers } from './money'
import { nomenclatureHandlers } from './nomenclature'
import { notificationsHandlers } from './notifications'
import { officeHandlers } from './office'
import { orderDocHandlers } from './orderDoc'
import { posHandlers } from './pos'
import { contractHandlers } from './contracts'
import { prepressHandlers } from './prepress'
import { printHandlers } from './print'
import { purgeHandlers } from './purge'
import { orderHandlers } from './orders'
import { productHandlers } from './products'
import { productionHandlers } from './production'
import { stockHandlers } from './stock'
import { systemHandlers } from './system'
import { searchHandlers } from './search'
import { shipmentHandlers } from './shipments'
import { userHandlers } from './users'

/**
 * Sections of VITE_REAL_API go to the real order-service: mocks/real.ts takes their handlers out,
 * unhandled requests bypass MSW and go through the Vite proxy (/api → VITE_API_TARGET).
 */
export const handlers = [
  ...authHandlers,
  ...userHandlers,
  ...officeHandlers,
  ...analyticsHandlers,
  ...productionHandlers,
  ...employeeHandlers,
  ...bafHandlers,
  ...searchHandlers,
  ...orderHandlers,
  // after the journal routes: /orders/:ref would shadow /orders/count, /orders/facets…
  ...orderDocHandlers,
  ...prepressHandlers,
  ...shipmentHandlers,
  ...mergedHandlers,
  ...moneyHandlers,
  ...posHandlers,
  ...printHandlers,
  ...catalogHandlers,
  ...productHandlers(),
  ...designHandlers,
  ...moduleHandlers,
  ...helpHandlers,
  ...garmentHandlers,
  ...nomenclatureHandlers,
  ...stockHandlers,
  ...equipmentHandlers,
  ...contractHandlers,
  ...clientsHandlers(),
  ...companyHandlers,
  ...branchHandlers,
  ...systemHandlers,
  ...notificationsHandlers,
  ...chatHandlers,
  ...purgeHandlers,
  ...financeHandlers,
  ...fundHandlers,
]
