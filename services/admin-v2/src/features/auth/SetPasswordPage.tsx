import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Logo } from '@/components/shared/Logo'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { MIN_PASSWORD } from '@/features/profile/model'
import { api, ApiError } from '@/lib/api'

import { useAcceptLink } from './api'
import { AuthCard } from './AuthCard'

/** /set-password#<token>: the link of an employee from «Вхід у систему». After `#` the token does not get into the logs. */
export function SetPasswordPage() {
  const navigate = useNavigate()
  const token = useLocation().hash.slice(1)
  const accept = useAcceptLink()
  // after the password is saved the link is dead: it must not be asked about again
  const person = useQuery({ queryKey: ['auth-link', token], queryFn: () => api.post<{ name: string; email: string }>('/auth/link/check', { token }), enabled: accept.isIdle || accept.isError, retry: false, staleTime: Infinity, refetchOnWindowFocus: false })
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [dead, setDead] = useState(false)
  const short = next !== '' && next.length < MIN_PASSWORD ? `Щонайменше ${MIN_PASSWORD} знаків` : undefined
  const differ = again !== '' && !next.startsWith(again) ? 'Паролі не збігаються' : undefined
  const ready = next.length >= MIN_PASSWORD && next === again
  const toLogin = { label: 'До входу', run: () => navigate('/login', { replace: true }) }

  const submit = () => {
    if (!ready || accept.isPending) return
    accept.mutate(
      { token, password: next },
      {
        onSuccess: () => navigate('/dashboard', { replace: true }),
        onError: (e) => (e instanceof ApiError && e.status === 410 ? setDead(true) : toast.error('Пароль не збережено', { description: e instanceof ApiError ? e.detail : undefined })),
      },
    )
  }
  const card = () => {
    if (dead || (person.error instanceof ApiError && person.error.status === 410)) return <AuthCard title="Посилання більше не діє" subtitle="Попросіть адміністратора надіслати нове." action={toLogin} />
    if (person.isError) return <AuthCard title="Не вдалося відкрити посилання" subtitle={person.error instanceof ApiError ? person.error.detail : undefined} action={{ label: 'Спробувати ще раз', busy: person.isFetching, run: () => void person.refetch() }} />
    if (!person.data) return <Skeleton className="h-[400px] w-[380px] max-w-full rounded-lg" />
    return (
      <AuthCard title="Задайте пароль" subtitle={person.data.name} action={{ label: 'Зберегти й увійти', disabled: !ready, busy: accept.isPending, run: submit }}>
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <Field label="Email" htmlFor="link-email">
            <Input id="link-email" type="email" autoComplete="username" disabled value={person.data.email} />
          </Field>
          <Field label="Новий пароль" htmlFor="link-password" error={short}>
            <Input id="link-password" type="password" autoComplete="new-password" autoFocus aria-invalid={Boolean(short) || undefined} value={next} onChange={(e) => setNext(e.target.value)} />
          </Field>
          <Field label="Новий пароль ще раз" htmlFor="link-again" error={differ}>
            <Input id="link-again" type="password" autoComplete="new-password" aria-invalid={Boolean(differ) || undefined} value={again} onChange={(e) => setAgain(e.target.value)} />
          </Field>
          <button type="submit" hidden />
        </form>
      </AuthCard>
    )
  }
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-7 bg-muted px-6 py-12">
      <Logo size="lg" />
      {card()}
    </div>
  )
}
