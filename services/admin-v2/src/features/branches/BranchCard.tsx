import { CircleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { StateBlock } from '@/components/shared/StateBlock'
import { TimeInput } from '@/components/shared/TimeInput'
import { Button } from '@/components/ui/button'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { NomCard } from '@/features/nomenclature/parts'
import type { BranchHours } from '@/features/production/types'
import { WeekDays } from '@/features/production/WeekDays'
import { ApiError } from '@/lib/api'
import { formatPhone, normalizePhone, phoneValid } from '@/lib/phone'
import { usePageTitle } from '@/lib/usePageTitle'

import { useBranchList, useSaveBranch } from './api'
import { hoursError } from './model'
import type { Branch, BranchRow } from './types'

const BLANK: Branch = { id: '', name: '', city: 'Київ', address: '', phone: '', messengerPhone: '', pickup: true, workshop: false, shelf: '', hours: { days: [1, 2, 3, 4, 5], start: '10:00', end: '19:00', lunchStart: '13:00', lunchMinutes: 0 }, transferHours: 0 }

/** /system/branches/:id — Branch-Card. */
export function BranchCard() {
  const { id = '' } = useParams()
  const q = useBranchList()
  const found = q.data?.find((b) => b.id === id)
  const branch = found && toBranch(found)
  if (!q.data && !q.isError) return <Skeleton className="h-[480px] rounded-lg" />
  if (!q.data || (id !== 'new' && !found))
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Філію не знайдено" />
      </section>
    )
  return <Form key={`${id}:${JSON.stringify(branch)}`} branch={branch ?? null} others={q.data.filter((b) => b.id !== id)} />
}

const toBranch = ({ employees: _e, equipment: _m, ...b }: BranchRow): Branch => b

function Form({ branch, others }: { branch: Branch | null; others: Branch[] }) {
  const navigate = useNavigate()
  const save = useSaveBranch()
  const [initial] = useState<Branch>(branch ?? BLANK)
  const [b, setB] = useState(initial)
  const passing = useRef(false)
  const up = (p: Partial<Branch>) => setB((x) => ({ ...x, ...p }))
  const hours = (p: Partial<BranchHours>) => setB((x) => ({ ...x, hours: { ...x.hours, ...p } }))
  usePageTitle(branch ? b.name : null)

  const dirty = JSON.stringify(b) !== JSON.stringify(initial)
  const wrongHours = hoursError(b.hours)
  const ready = b.name.trim() !== '' && b.address.trim() !== '' && !wrongHours && [b.phone, b.messengerPhone].every((p) => !p || phoneValid(p))
  const submit = () =>
    save.mutate(
      { id: branch?.id ?? 'new', body: b },
      {
        onSuccess: (saved) => {
          toast.success(`Філія «${saved.name}»: збережено`)
          if (branch) return
          passing.current = true
          navigate(`/system/branches/${saved.id}`, { replace: true })
        },
        onError: (x) => toast.error('Не вдалося зберегти', { description: x instanceof ApiError ? x.detail : undefined }),
      },
    )
  const text = (key: 'name' | 'city' | 'address' | 'shelf' | 'sign' | 'map', label: string, more?: React.ComponentProps<'input'>) => (
    <Field label={label}>
      <Input value={b[key] ?? ''} aria-label={label} onChange={(x) => up({ [key]: x.target.value })} {...more} />
    </Field>
  )
  const time = (key: 'start' | 'end' | 'lunchStart', label: string) => (
    <Field label={label}>
      <TimeInput aria-label={label} value={b.hours[key]} onChange={(v) => hours({ [key]: v })} />
    </Field>
  )
  // at least one workshop and one place of collecting have to stay
  const lastPickup = b.pickup && !others.some((x) => x.pickup)
  const lastWorkshop = b.workshop && !others.some((x) => x.workshop)
  return (
    <>
      <div className="flex min-h-9 items-center gap-2">
        <Button disabled={!dirty || !ready || save.isPending} onClick={submit}>
          {branch ? 'Зберегти' : 'Додати'}
        </Button>
        <Button variant="outline" disabled={!dirty && Boolean(branch)} onClick={() => (branch ? setB(initial) : navigate('/system/branches'))}>
          Скасувати
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] phone:grid-cols-1 items-start gap-[14px]">
          <div className="flex min-w-0 flex-col gap-[14px]">
            <NomCard title="Філія">
              {text('name', 'Назва', { autoFocus: !branch })}
              <div className="grid grid-cols-[140px_minmax(0,1fr)] gap-2.5">
                {text('city', 'Місто')}
                {text('address', 'Адреса')}
              </div>
              {text('sign', 'Вивіска')}
              {text('map', 'Посилання на мапу', { inputMode: 'url' })}
            </NomCard>
            <NomCard title="Контакти">
              <PhoneField label="Телефон" value={b.phone} onChange={(phone) => up({ phone })} />
              <PhoneField label="Месенджери" value={b.messengerPhone} onChange={(messengerPhone) => up({ messengerPhone })} />
            </NomCard>
          </div>
          <div className="flex min-w-0 flex-col gap-[14px]">
            <NomCard title="Робочі години">
              <WeekDays value={b.hours.days} onChange={(days) => hours({ days })} />
              <div className="grid grid-cols-4 phone:grid-cols-2 gap-2.5">
                {time('start', 'Початок')}
                {time('end', 'Кінець')}
                {time('lunchStart', 'Обід о')}
                <Field label="Обід">
                  <InputWithUnit unit="хв" inputMode="numeric" aria-label="Тривалість обіду" value={b.hours.lunchMinutes} onChange={(x) => hours({ lunchMinutes: Number(x.target.value.replace(/\D/g, '')) })} />
                </Field>
              </div>
              {wrongHours && (
                <p role="alert" className="m-0 text-xs leading-4 text-destructive">
                  {wrongHours}
                </p>
              )}
            </NomCard>
            <NomCard title="Призначення">
              <label className="flex items-center justify-between gap-3 text-sm">
                Цех
                <Switch checked={b.workshop} disabled={lastWorkshop} onCheckedChange={(workshop) => up({ workshop })} />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm">
                Видача замовлень
                <Switch checked={b.pickup} disabled={lastPickup} onCheckedChange={(pickup) => up({ pickup })} />
              </label>
              {b.pickup && text('shelf', 'Місце видачі')}
              {others.length > 0 && (
                <Field label="Перевезення з інших філій">
                  <InputWithUnit unit="год" inputMode="numeric" value={b.transferHours} onChange={(x) => up({ transferHours: Number(x.target.value.replace(/\D/g, '')) })} />
                </Field>
              )}
            </NomCard>
          </div>
        </div>
      </div>
      <LeaveGuard dirty={dirty} passing={passing} name={b.name.trim() || 'Нова філія'} />
    </>
  )
}

/** Free typing, formatted when the field is left. */
function PhoneField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const error = draft === null && value && !phoneValid(value) ? 'Перевірте номер' : undefined
  return (
    <Field label={label} error={error}>
      <Input
        type="tel"
        className="num"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        value={draft ?? formatPhone(value)}
        onChange={(e) => {
          setDraft(e.target.value)
          onChange(normalizePhone(e.target.value))
        }}
        onBlur={() => setDraft(null)}
      />
    </Field>
  )
}
