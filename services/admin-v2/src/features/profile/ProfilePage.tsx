import { Check, KeyRound, LogOut, Moon, Sun } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { useEmployees } from '@/features/employees/api'
import { weekDays } from '@/features/employees/hours'
import { ABSENCE_LABEL } from '@/features/employees/view'
import { attempt } from '@/features/money/form'
import { Card, Chip } from '@/features/money/parts'
import { isAbsent, shiftOf, ymd } from '@/features/production/model/calendar'
import { SaveBar } from '@/features/settings/SettingsShell'
import { useDraft } from '@/features/settings/useDraft'
import { now } from '@/lib/clock'
import { formatDate, formatDateTime, formatDayMonth } from '@/lib/format'
import { ROLE_LABEL } from '@/lib/permissions'
import { formatPhone, normalizePhone, phoneValid } from '@/lib/phone'
import { useUiStore } from '@/lib/uiStore'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { useAccess, useProfileWrites } from './api'
import { emailValid, MIN_PASSWORD, passwordError, profileError } from './model'

/** «Профіль» (/profile, Profile, Profile-Password): every role */
export function ProfilePage() {
  usePageTitle('Профіль')
  const user = useCurrentUser()
  const writes = useProfileWrites()
  const { value, dirty, up, reset } = useDraft({ name: user.name, lastname: user.lastname ?? '', phone: formatPhone(normalizePhone(user.phone1 ?? '')), email: user.email, telegram: user.telegram ?? '' })
  const p = value!
  const { theme, setTheme, trainingHidden, setTrainingHidden } = useUiStore()
  const people = useEmployees().data
  const me = people?.employees.find((e) => e.id === user.id)
  const field = (label: string, key: keyof typeof p, ok = true, error?: string) => (
    <Field label={label} error={ok ? undefined : error}>
      <Input className={key === 'phone' ? 'num' : undefined} aria-label={label} aria-invalid={!ok || undefined} maxLength={80} value={p[key]} onChange={(e) => up((v) => ({ ...v, [key]: e.target.value }))} />
    </Field>
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <SaveBar name="Профіль" dirty={dirty} error={Boolean(profileError(p))} save={() => writes.save(p)} reset={reset} />
      <div className="grid flex-none grid-cols-[minmax(0,2fr)_minmax(0,3fr)] phone:grid-cols-1 items-start gap-4">
        <div className="flex flex-col gap-4">
          <Card title="Мої дані">
            <div className="flex flex-col gap-4 p-4">
              <div className="grid grid-cols-2 gap-3">
                {field('Імʼя', 'name', Boolean(p.name.trim()))}
                {field('Прізвище', 'lastname', Boolean(p.lastname.trim()))}
              </div>
              <Field label="Посада">
                <Input disabled aria-label="Посада" value={me?.title ?? ROLE_LABEL[user.role.role]} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                {field('Телефон', 'phone', !p.phone.trim() || phoneValid(normalizePhone(p.phone)), 'Перевірте номер')}
                {field('Telegram', 'telegram')}
              </div>
              {field('E-mail', 'email', emailValid(p.email), 'Перевірте e-mail')}
            </div>
          </Card>
          <Card title="Вигляд">
            <div className="flex flex-col gap-4 p-4">
              <Segmented
                ariaLabel="Тема"
                className="flex w-full *:flex-1 *:justify-center"
                value={theme}
                onChange={setTheme}
                options={[
                  { value: 'light', label: <><Sun />Світла</> },
                  { value: 'dark', label: <><Moon />Темна</> },
                ]}
              />
              <label className="flex min-h-9 items-center justify-between gap-4 text-sm phone:min-h-11">
                Кнопка «Навчання»
                <Switch aria-label="Кнопка «Навчання»" checked={!trainingHidden[user.id]} onCheckedChange={(v) => setTrainingHidden(user.id, !v)} />
              </label>
            </div>
          </Card>
        </div>
        <div className="flex flex-col gap-4">
          <Access />
          <Card title="Мій графік" className="overflow-hidden">
            {!people ? <Skeleton className="m-4 h-32" /> : me ? <Schedule people={people} id={me.id} /> : <p className="m-0 p-4 text-sm text-muted-foreground">Графіка немає</p>}
          </Card>
        </div>
      </div>
    </div>
  )
}

function Access() {
  const a = useAccess().data
  const writes = useProfileWrites()
  const [ask, setAsk] = useState(false)
  const [closing, setClosing] = useState<string | null>(null)
  const close = async (id: string) => {
    setClosing(id)
    await attempt('Сеанс не завершено')(writes.closeSession(id), () => toast.success('Сеанс завершено'))
    setClosing(null)
  }
  return (
    <Card title="Вхід">
      {!a ? (
        <Skeleton className="m-4 h-28" />
      ) : (
        <ul className="num m-0 list-none divide-y p-0 text-sm">
          <Row title="Пароль" sub={a.passwordAt ? `змінено ${formatDate(a.passwordAt)}` : ''}>
            <Button size="sm" variant="outline" onClick={() => setAsk(true)}>
              <KeyRound />
              Змінити пароль
            </Button>
          </Row>
          {a.sessions.map((s) => (
            <Row key={s.id} title={s.device} sub={[s.city, formatDateTime(s.at)].filter(Boolean).join(' · ')}>
              {s.current ? (
                <Chip className="bg-success-soft text-success">Цей пристрій</Chip>
              ) : (
                <Button size="icon-sm" variant="ghost" aria-label={`Завершити сеанс: ${s.device}`} title="Завершити сеанс" disabled={closing === s.id} onClick={() => void close(s.id)}>
                  <LogOut />
                </Button>
              )}
            </Row>
          ))}
        </ul>
      )}
      {ask && <PasswordDialog onClose={() => setAsk(false)} />}
    </Card>
  )
}

const Row = ({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) => (
  <li className="flex min-h-14 items-center justify-between gap-3 px-4">
    <span className="min-w-0">
      <span className="block truncate font-medium">{title}</span>
      <span className="block text-xs leading-4 text-muted-foreground">{sub}</span>
    </span>
    {children}
  </li>
)

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const writes = useProfileWrites()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const wrong = next ? passwordError(current, next) : null
  const differ = again && again !== next ? 'Паролі не збігаються' : null
  const input = (label: string, value: string, set: (v: string) => void, error: string | null, autoComplete: string) => (
    <Field label={label} error={error ?? undefined}>
      <Input type="password" autoComplete={autoComplete} aria-label={label} aria-invalid={Boolean(error) || undefined} value={value} onChange={(e) => set(e.target.value)} />
    </Field>
  )
  return (
    <FormDialog
      title="Змінити пароль"
      width={440}
      onClose={onClose}
      action={{
        label: 'Змінити пароль',
        icon: <Check />,
        disabled: !current || next.length < MIN_PASSWORD || Boolean(wrong) || again !== next,
        run: () =>
          attempt('Пароль не змінено')(writes.password(current, next), () => {
            toast.success('Пароль змінено', { description: 'Інші сеанси завершено' })
            onClose()
          }),
      }}
    >
      {input('Поточний пароль', current, setCurrent, null, 'current-password')}
      {input('Новий пароль', next, setNext, wrong, 'new-password')}
      {input('Новий пароль ще раз', again, setAgain, differ, 'new-password')}
    </FormDialog>
  )
}

/** this week and the next one, only to look at */
function Schedule({ people, id }: { people: NonNullable<ReturnType<typeof useEmployees>['data']>; id: string }) {
  const e = people.employees.find((x) => x.id === id)!
  const today = ymd(now())
  const days = weekDays(today, 2)
  return (
    <table className="num w-full table-fixed border-collapse text-center text-[13px]">
      <thead>
        <tr className="[&>th]:h-9 [&>th]:border-b [&>th]:text-xs [&>th]:font-medium [&>th]:text-muted-foreground">
          {['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'].map((d) => (
            <th key={d}>{d}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {[days.slice(0, 7), days.slice(7)].map((week) => (
          <tr key={week[0]} className="[&:last-child>td]:border-b-0">
            {week.map((d) => {
              const away = isAbsent(e, d)
              const h = shiftOf(e, d, people)
              return (
                <td key={d} className={cn('h-[60px] border-b px-0.5', d === today && 'bg-accent')} aria-current={d === today ? 'date' : undefined}>
                  <span className="block text-xs text-muted-foreground">{formatDayMonth(d)}</span>
                  <span className={cn('block truncate', h || away ? 'font-medium' : 'text-muted-foreground')}>{away ? ABSENCE_LABEL[away.type] : h ? `${h.start}–${h.end}` : '—'}</span>
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
