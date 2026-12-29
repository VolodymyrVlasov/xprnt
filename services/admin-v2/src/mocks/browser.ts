import { setupWorker } from 'msw/browser'

import { SAMPLE_CLIENTS } from '@/lib/env'

import { handlers } from './handlers'
import { clientsHandlers } from './handlers/clients'
import { API } from './handlers/utils'
import { withoutReal } from './real'

export { startNewOrderSimulation } from './simulation'

export const worker = setupWorker(...withoutReal(handlers), ...(SAMPLE_CLIENTS ? clientsHandlers(API + SAMPLE_CLIENTS) : []))
