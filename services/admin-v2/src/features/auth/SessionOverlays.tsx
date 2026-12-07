import { Clock, LogOut } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'

import { logout, refreshSession } from './api'
import { useAuthStore } from './authStore'
import { LoginCard } from './LoginCard'
import { COUNTDOWN_MS, IDLE_MINUTES, useSessionStore } from './sessionStore'

/** Dimmed + blurred backdrop. Esc and clicks on it close nothing (logic/01-login.md, p. 6). */
function Overlay({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[60] flex items-start justify-center bg-overlay pt-[150px] backdrop-blur-[6px]">
      {children}
    </div>
  )
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function IdleDialog() {
  const idleSince = useSessionStore((s) => s.idleSince)
  const navigate = useNavigate()
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(t)
  }, [])

  const left = idleSince ? Math.max(0, COUNTDOWN_MS - (now - idleSince)) : COUNTDOWN_MS
  const minutesLeft = Math.ceil(left / 60_000)

  return (
    <Overlay label="Ви ще тут?">
      <section className="flex h-[520px] w-[380px] flex-none flex-col gap-5 rounded-lg border bg-card p-6 text-card-foreground shadow-xs">
        <div className="flex flex-none flex-col gap-1">
          <h2 className="m-0 text-xl leading-7 font-semibold tracking-[-0.01em]">Ви ще тут?</h2>
          <p className="m-0 text-muted-foreground">{Math.round(IDLE_MINUTES)} хв без дій. Сесія завершиться через:</p>
        </div>
        <div className="flex h-[224px] flex-none flex-col items-center justify-center gap-3 text-center">
          <div className="grid size-12 place-items-center rounded-xl bg-muted text-muted-foreground">
            <Clock className="size-6" />
          </div>
          <div className="num text-[40px] leading-[48px] font-semibold tracking-[-0.02em]" aria-hidden="true">
            {mmss(left)}
          </div>
          {/* announced once per minute */}
          <span className="sr-only" aria-live="polite">
            До завершення сесії {minutesLeft} хв
          </span>
          <div className="h-1 w-full overflow-hidden rounded-xs bg-muted">
            <div className="h-full bg-primary transition-[width] duration-1000 ease-linear" style={{ width: `${(left / COUNTDOWN_MS) * 100}%` }} />
          </div>
          <p className="m-0 text-[13px] leading-[18px] text-muted-foreground">
            Після завершення відліку ми вийдемо з облікового запису. Незбережені зміни залишаться в чернетці.
          </p>
        </div>
        <div className="mt-auto flex flex-none flex-col gap-3">
          <Button
            autoFocus
            className="w-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await refreshSession()
              } catch {
                toast.error('Не вдалося продовжити сесію', { position: 'top-center' })
              } finally {
                setBusy(false)
              }
            }}
          >
            Так, я тут
          </Button>
          <div className="h-4" />
          <Button
            variant="outline"
            className="w-full"
            onClick={async () => {
              await logout()
              navigate('/login', { replace: true })
            }}
          >
            <LogOut />
            Вийти
          </Button>
        </div>
      </section>
    </Overlay>
  )
}

function ExpiredDialog() {
  const user = useAuthStore((s) => s.user)
  // Same user → the overlay closes and the page (never unmounted) continues;
  // another user → finishLogin requests a redirect to their dashboard (see AppLayout).
  return (
    <Overlay label="Сесія завершилась">
      <LoginCard
        titleAs="h2"
        title="Сесія завершилась"
        subtitle={`${Math.round(IDLE_MINUTES * 2)} хв без дій. Увійдіть знову — дані на сторінці збережено.`}
        defaultEmail={user?.email ?? ''}
      />
    </Overlay>
  )
}

export function SessionOverlays() {
  const phase = useSessionStore((s) => s.phase)
  if (phase === 'idle') return <IdleDialog />
  if (phase === 'expired') return <ExpiredDialog />
  return null
}
