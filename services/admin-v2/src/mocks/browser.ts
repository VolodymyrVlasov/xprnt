import { setupWorker } from 'msw/browser'

import { handlers } from './handlers'
import { withoutReal } from './real'

export { startNewOrderSimulation } from './simulation'

export const worker = setupWorker(...withoutReal(handlers))
