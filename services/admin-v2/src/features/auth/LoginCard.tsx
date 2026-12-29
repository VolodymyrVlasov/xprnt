import { Clock4, LoaderCircle, Mail, Smartphone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { User } from '@/types'

import { useModuleOn } from '@/features/modules/api'
import { AuthCard } from './AuthCard'
import { useEmailLogin, useGoogleLogin, useSmsSendCode, useSmsVerify } from './api'

const RESEND_SECONDS = 60

/** Login errors: red field border + toast top-center, 6 s (Login-States artboard). */
function loginError(title: string, description?: string) {
  toast.error(title, { id: 'login-error', description, position: 'top-center', duration: 6000 })
}

function maskPhone(phone: string): string {
  const d = phone.replace(/\D/g, '')
  if (d.length < 9) return phone
  const local = d.slice(-9)
  return `+380 ${local.slice(0, 2)} ••• •• ${local.slice(-2)}`
}

/**
 * The 380 × 520 login card. Tabs, fields and both buttons keep their positions in every state;
 * only the card body changes. Used by the login page and the «Сесія завершилась» overlay.
 */
export function LoginCard({
  title,
  subtitle,
  defaultEmail = '',
  onSuccess,
  titleAs: Title = 'h1',
}: {
  title: string
  subtitle: string
  defaultEmail?: string
  /** Only called while the card is still mounted; session side effects live in finishLogin. */
  onSuccess?: (user: User) => void
  titleAs?: 'h1' | 'h2'
}) {
  const [tab, setTab] = useState<'email' | 'sms'>('email')
  const [email, setEmail] = useState(defaultEmail)
  const [password, setPassword] = useState('')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [smsStep, setSmsStep] = useState<'phone' | 'code'>('phone')
  const [invalid, setInvalid] = useState<Set<string>>(new Set())
  const [closed, setClosed] = useState<string | null>(null)
  const [resendLeft, setResendLeft] = useState(0)

  const emailLogin = useEmailLogin()
  const sendCode = useSmsSendCode()
  const verify = useSmsVerify()
  const google = useGoogleLogin()
  const moduleOn = useModuleOn()
  const busy = emailLogin.isPending || sendCode.isPending || verify.isPending || google.isPending

  useEffect(() => {
    if (resendLeft <= 0) return
    const t = window.setTimeout(() => setResendLeft((s) => s - 1), 1000)
    return () => window.clearTimeout(t)
  }, [resendLeft])

  /** the account is right, but it may not enter: a screen instead of a toast */
  const refused = (e: unknown) => {
    if (!(e instanceof ApiError) || e.status !== 403) return false
    setPassword('')
    setClosed(e.detail)
    return true
  }
  const mark = (...fields: string[]) => setInvalid(new Set(fields))
  const clearMark = (field: string) =>
    setInvalid((prev) => {
      if (!prev.has(field)) return prev
      const next = new Set(prev)
      next.delete(field)
      return next
    })

  const submitEmail = () => {
    const empty = [!email.trim() && 'email', !password && 'password'].filter(Boolean) as string[]
    if (empty.length) {
      mark(...empty)
      return loginError('Заповніть email і пароль', 'Обидва поля обовʼязкові.')
    }
    emailLogin.mutate(
      { email: email.trim(), password },
      {
        onSuccess,
        onError: (e) => {
          if (refused(e)) return
          const status = e instanceof ApiError ? e.status : 0
          mark(...(status === 401 ? ['password'] : []))
          loginError(status === 401 ? 'Неправильний email або пароль' : status === 429 ? 'Забагато спроб' : 'Не вдалося увійти', e instanceof ApiError ? e.detail : undefined)
        },
      },
    )
  }

  const submitPhone = () => {
    if (phone.replace(/\D/g, '').length < 9) {
      mark('phone')
      return loginError('Вкажіть номер телефону', 'Наприклад, +380 67 214 55 90.')
    }
    sendCode.mutate(phone, {
      onSuccess: () => {
        setSmsStep('code')
        setCode('')
        setInvalid(new Set())
        setResendLeft(RESEND_SECONDS)
      },
      onError: () => {
        mark('phone')
        loginError('Не вдалося надіслати код', 'Спробуйте ще раз за хвилину.')
      },
    })
  }

  const submitCode = (value = code) => {
    if (value.length !== 6) {
      mark('code')
      return loginError('Введіть 6 цифр коду', 'Код прийшов в SMS.')
    }
    verify.mutate(
      { phone, code: value },
      {
        onSuccess,
        onError: (e) => {
          if (refused(e)) return
          mark('code')
          loginError('Неправильний код', e instanceof ApiError && e.status === 429 ? 'Надішліть новий код.' : 'Перевірте SMS і введіть код ще раз.')
        },
      },
    )
  }

  const submitGoogle = () =>
    google.mutate(undefined, {
      onSuccess,
      onError: (e) => {
        if (!refused(e)) loginError('Не вдалося увійти через Google', e instanceof ApiError ? e.detail : undefined)
      },
    })

  const primary =
    tab === 'email'
      ? { label: 'Увійти', busyLabel: 'Входимо…', run: submitEmail, pending: emailLogin.isPending }
      : smsStep === 'phone'
        ? { label: 'Отримати код', busyLabel: 'Надсилаємо…', run: submitPhone, pending: sendCode.isPending }
        : { label: 'Підтвердити', busyLabel: 'Перевіряємо…', run: () => submitCode(), pending: verify.isPending }

  if (closed) return <AuthCard titleAs={Title} title={closed} subtitle="Зверніться до адміністратора." action={{ label: 'До входу', run: () => setClosed(null) }} />

  return (
    <section
      aria-label={title}
      className={cn(
        'flex w-[380px] flex-none flex-col gap-5 rounded-lg border bg-card p-6 text-card-foreground shadow-xs',
        // without the modules «SMS» and «Google» there is nothing to hold the place for
        (moduleOn('sms') || moduleOn('google')) && 'h-[520px]',
      )}
    >
      <div className="flex flex-none flex-col gap-1">
        <Title className="m-0 text-xl leading-7 font-semibold tracking-[-0.01em]">{title}</Title>
        <p className="m-0 text-muted-foreground">{subtitle}</p>
      </div>

      {moduleOn('sms') && (
        <Tabs value={tab} onValueChange={(v) => { setTab(v as 'email' | 'sms'); setInvalid(new Set()) }} className="flex-none">
          <TabsList className="grid h-9 w-full grid-cols-2 rounded-lg p-[3px]">
            <TabsTrigger value="email" disabled={busy} className="h-[30px]">
              <Mail />
              Email
            </TabsTrigger>
            <TabsTrigger value="sms" disabled={busy} className="h-[30px]">
              <Smartphone />
              SMS
            </TabsTrigger>
          </TabsList>
        </Tabs>
      )}

      <form
        className="flex h-[168px] flex-none flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          primary.run()
        }}
      >
        {tab === 'email' && (
          <>
            <Field label="Email" htmlFor="login-email">
              <Input
                id="login-email"
                type="email"
                autoComplete="username"
                placeholder="name@xprnt.ua"
                value={email}
                disabled={busy}
                aria-invalid={invalid.has('email') || undefined}
                onChange={(e) => {
                  setEmail(e.target.value)
                  clearMark('email')
                }}
              />
            </Field>
            <div className="flex flex-col gap-1">
              <Field label="Пароль" htmlFor="login-password">
                <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                value={password}
                disabled={busy}
                aria-invalid={invalid.has('password') || undefined}
                onChange={(e) => {
                  setPassword(e.target.value)
                  clearMark('password')
                }}
              />
              </Field>
              <a
                href="#"
                className="self-end text-xs leading-4 no-underline hover:underline"
                onClick={(e) => {
                  e.preventDefault()
                  toast('Зверніться до адміністратора', { id: 'login-forgot', description: 'Він скине пароль і надішле нове посилання.', position: 'top-center' })
                }}
              >
                Забули пароль?
              </a>
            </div>
          </>
        )}

        {tab === 'sms' && smsStep === 'phone' && (
          <>
            <Field label="Номер телефону" htmlFor="login-phone">
              <Input
                id="login-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                className="num"
                placeholder="+380 67 214 55 90"
                value={phone}
                disabled={busy}
                aria-invalid={invalid.has('phone') || undefined}
                onChange={(e) => {
                  setPhone(e.target.value)
                  clearMark('phone')
                }}
              />
            </Field>
            <p className="m-0 text-[13px] leading-[18px] text-muted-foreground">Надішлемо 6-значний код в SMS. Код діє 5 хвилин.</p>
          </>
        )}

        {tab === 'sms' && smsStep === 'code' && (
          <>
            <div className="flex flex-col gap-2">
              <span className="text-xs leading-4 font-medium text-field-label">Код з SMS</span>
              <InputOTP
                maxLength={6}
                value={code}
                disabled={busy}
                autoFocus
                aria-label="Код з SMS"
                onChange={(v) => {
                  setCode(v.replace(/\D/g, ''))
                  clearMark('code')
                }}
                onComplete={(v: string) => submitCode(v)}
                containerClassName="w-full"
              >
                <InputOTPGroup className="w-full justify-between">
                  {Array.from({ length: 6 }, (_, i) => (
                    <InputOTPSlot
                      key={i}
                      index={i}
                      aria-invalid={invalid.has('code') || undefined}
                      className="h-12 w-11 rounded-md border bg-background font-mono text-xl font-semibold first:rounded-md last:rounded-md"
                    />
                  ))}
                </InputOTPGroup>
              </InputOTP>
            </div>
            <p className="m-0 text-[13px] leading-[18px] text-muted-foreground">
              Надіслали на <span className="num">{maskPhone(phone)}</span> ·{' '}
              <a
                href="#"
                className="no-underline hover:underline"
                onClick={(e) => {
                  e.preventDefault()
                  setSmsStep('phone')
                  setInvalid(new Set())
                }}
              >
                Змінити номер
              </a>
            </p>
          </>
        )}
        <button type="submit" hidden />
      </form>

      <div className="mt-auto flex flex-none flex-col gap-3">
        <Button className="w-full" disabled={busy} aria-busy={primary.pending || undefined} onClick={primary.run}>
          {primary.pending && <LoaderCircle className="animate-spin" />}
          {primary.pending ? primary.busyLabel : primary.label}
        </Button>
        {((tab === 'sms' && smsStep === 'code') || moduleOn('google')) && (
          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-border" />
            <span className="text-xs leading-4 text-muted-foreground">або</span>
            <div className="h-px flex-1 bg-border" />
          </div>
        )}
        {tab === 'sms' && smsStep === 'code' ? (
          <Button variant="outline" className="w-full" disabled={busy || resendLeft > 0} onClick={submitPhone}>
            <Clock4 />
            <span>
              Надіслати код ще раз
              {resendLeft > 0 && (
                <>
                  {' · '}
                  <span className="num">
                    {Math.floor(resendLeft / 60)}:{String(resendLeft % 60).padStart(2, '0')}
                  </span>
                </>
              )}
            </span>
          </Button>
        ) : moduleOn('google') ? (
          <Button variant="outline" className="w-full" disabled={busy} onClick={submitGoogle}>
            {google.isPending ? (
              <LoaderCircle className="animate-spin" />
            ) : (
              <span
                aria-hidden="true"
                className={cn('grid size-[18px] place-items-center rounded-full border-[1.5px] border-input text-[11px] leading-none font-bold')}
              >
                G
              </span>
            )}
            Увійти через Google
          </Button>
        ) : null}
      </div>
    </section>
  )
}
