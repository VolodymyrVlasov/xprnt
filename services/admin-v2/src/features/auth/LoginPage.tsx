import { Navigate, useLocation, useNavigate } from 'react-router'

import { Logo } from '@/components/shared/Logo'
import { HelpSheet } from '@/components/layout/HelpSheet'
import { useUiStore } from '@/lib/uiStore'

import { useAuthStore } from './authStore'
import { LoginCard } from './LoginCard'

/** screens/01-login/Main.html */
export function LoginPage() {
  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/dashboard'

  if (token && user) return <Navigate to={from} replace />

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-7 bg-muted px-6 py-12">
      <Logo size="lg" />
      <LoginCard title="Вхід до xprnt" subtitle="Адмін-панель друкарні" onSuccess={() => navigate(from, { replace: true })} />
      <p className="m-0 text-xs leading-4 text-muted-foreground">
        Обліковий запис видає адміністратор друкарні ·{' '}
        <a
          href="#"
          className="no-underline hover:underline"
          onClick={(e) => {
            e.preventDefault()
            useUiStore.getState().setHelpOpen(true)
          }}
        >
          Підтримка
        </a>
      </p>
      <HelpSheet />
    </div>
  )
}
