import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'

import { Logo } from '@/components/shared/Logo'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api'

import { finishGoogle } from './api'
import { AuthCard } from './AuthCard'

/** /auth/google/callback: «Адреса повернення» of the module «Google» */
export function GooglePage() {
  const navigate = useNavigate()
  const [query] = useSearchParams()
  const [problem, setProblem] = useState<ApiError | null>(null)
  // the code works once, and effects run twice in development
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    finishGoogle(query).then(
      () => navigate('/dashboard', { replace: true }),
      (e: unknown) => setProblem(e instanceof ApiError ? e : new ApiError(0, 'Не вдалося увійти через Google', null)),
    )
  }, [navigate, query])
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-7 bg-muted px-6 py-12">
      <Logo size="lg" />
      {problem ? (
        <AuthCard title={problem.detail} subtitle={problem.status === 403 ? 'Зверніться до адміністратора.' : undefined} action={{ label: 'До входу', run: () => navigate('/login', { replace: true }) }} />
      ) : (
        <Skeleton className="h-[400px] w-[380px] max-w-full rounded-lg" />
      )}
    </div>
  )
}
