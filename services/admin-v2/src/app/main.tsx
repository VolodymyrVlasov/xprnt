import '@/styles/globals.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { initTheme } from '@/lib/uiStore'

import { App } from './App'

async function enableMocks() {
  // Mocks are on unless explicitly disabled (VITE_USE_MOCKS=false)
  if (import.meta.env.VITE_USE_MOCKS === 'false') return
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
