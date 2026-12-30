import '@/lib/lanAddress'
import '@/styles/globals.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { refreshMe } from '@/features/auth/api'
import { REAL_ORDERS, REAL_PEOPLE, USE_MOCKS } from '@/lib/env'
import { initTheme } from '@/lib/uiStore'

import { App } from './App'

async function enableMocks() {
  if (!USE_MOCKS) return
  const { worker, startNewOrderSimulation } = await import('@/mocks/browser')
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true })
  if (!REAL_ORDERS) startNewOrderSimulation()
}

initTheme()

enableMocks().then(() => (REAL_PEOPLE ? refreshMe() : undefined)).then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
