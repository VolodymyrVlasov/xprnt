import { setupWorker } from 'msw/browser'

import { handlers } from './handlers'

export { startNewOrderSimulation } from './simulation'

export const worker = setupWorker(...handlers)
