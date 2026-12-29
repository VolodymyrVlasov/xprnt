import '@/styles/globals.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { USE_MOCKS } from '@/lib/env'
import { initTheme } from '@/lib/uiStore'

import { App } from './App'

async function enableMocks() {
  if (!USE_MOCKS) return
  const { worker, startNewOrderSimulation } = await import('@/mocks/browser')
  await worker.start({ onUnhandledFrame: 'bypass', quiet: true })
  startNewOrderSimulation()
}

initTheme()

enableMocks().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
