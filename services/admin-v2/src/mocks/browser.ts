import { setupWorker } from 'msw/browser'

import { SAMPLE_CLIENTS, SAMPLE_PRODUCTS } from '@/lib/env'

import { bridges } from './bridge'
import { handlers } from './handlers'
import { clientsHandlers } from './handlers/clients'
import { productHandlers } from './handlers/products'
import { API } from './handlers/utils'
import { withoutReal } from './real'

export { startNewOrderSimulation } from './simulation'

export const worker = setupWorker(
  ...bridges,
  ...withoutReal(handlers),
  ...(SAMPLE_CLIENTS ? clientsHandlers(API + SAMPLE_CLIENTS) : []),
  ...(SAMPLE_PRODUCTS ? productHandlers(API + SAMPLE_PRODUCTS) : []),
)
