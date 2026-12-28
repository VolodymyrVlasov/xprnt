import { CircleAlert, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { BranchField } from '@/features/branches/BranchField'
import { useBranchScope } from '@/features/branches/scope'
import { NomCard } from '@/features/nomenclature/parts'
import { ymd } from '@/features/production/model/calendar'
import type { Absence, AbsenceType, Employee, PlanRole } from '@/features/production/types'
import { KIND_COLOR, KIND_LABEL, KINDS } from '@/features/production/view'
import { ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import { formatMinutes } from '@/lib/format'
import { ROLE_LABEL, ROLES } from '@/lib/permissions'
import { usePageTitle } from '@/lib/usePageTitle'
import type { Role } from '@/types'

import { type EmployeesState, useEmployees, useSaveEmployee, useWorkOps } from './api'
import { hoursOf, weekDays } from './hours'
import { Preview, RuleEditor } from './RuleEditor'
import { ScheduleDialog } from './ScheduleDialog'
import { ABSENCE_LABEL, fullName, newRule, PLAN_LABEL, ruleText } from './view'

const BLANK: Employee = { id: '', name: '', lastname: '', title: '', phone: '', email: '', role: 'postpress', plan: 'main', scheduleId: null, otherJob: null, absences: [], branchId: '', extraBranchIds: [] }
const TRAVEL_MIN = 60
const NO_SCHEDULE = 'none'

/** /system/employees/:id — Emp-Card. */
export function EmployeeCard() {
  const { id = '' } = useParams()
  const q = useEmployees()
  const found = q.data?.employees.find((e) => e.id === id)
  if (!q.data && !q.isError) return <Skeleton className="h-[480px] rounded-lg" />
  if (!q.data || (id !== 'new' && !found))
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Працівника не знайдено" />
      </section>
    )
  return <Form key={`${id}:${JSON.stringify(found)}`} data={q.data} employee={found ?? null} />
}

function Form({ data, employee }: { data: EmployeesState; employee: Employee | null }) {
  const { multi, branchId } = useBranchScope()
  const navigate = useNavigate()
  const save = useSaveEmployee()
  const [initial] = useState<Employee>(() => employee ?? { ...BLANK, scheduleId: data.schedules[0]?.id ?? null, branchId: branchId ?? '' })
  const [e, setE] = useState(initial)
  const [schedule, setSchedule] = useState<'new' | 'edit' | null>(null)
  const leaving = useRef(false)
  const up = (p: Partial<Employee>) => setE((x) => ({ ...x, ...p }))
  usePageTitle(employee ? fullName(e) || null : null)

  const dirty = JSON.stringify(e) !== JSON.stringify(initial)
  const ready = e.name.trim() !== '' && e.lastname.trim() !== '' && e.title.trim() !== '' && (!multi || e.branchId !== '')
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !leaving.current && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return
    const h = (x: BeforeUnloadEvent) => x.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const own = data.schedules.find((s) => s.id === e.scheduleId)
  const submit = () =>
    save.mutate(
      { id: employee?.id ?? 'new', body: e },
      {
        onSuccess: (saved) => {
          toast.success(`${fullName(saved)}: збережено`)
          if (employee) return
          leaving.current = true
          navigate(`/system/employees/${saved.id}`, { replace: true })
        },
        onError: (x) => toast.error('Не вдалося зберегти', { description: x instanceof ApiError ? x.detail : undefined }),
      },
    )
  const text = (key: 'name' | 'lastname' | 'title' | 'phone' | 'email', label: string, more?: React.ComponentProps<'input'>) => (
    <Field label={label}>
      <Input value={e[key]} onChange={(x) => up({ [key]: x.target.value })} {...more} />
    </Field>
  )
  return (
    <>
      <div className="flex min-h-9 items-center gap-2">
        <Button disabled={!dirty || !ready || save.isPending} onClick={submit}>
          {employee ? 'Зберегти' : 'Додати'}
        </Button>
        <Button variant="outline" disabled={!dirty && Boolean(employee)} onClick={() => (employee ? setE(initial) : navigate('/system/employees'))}>
          Скасувати
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] phone:grid-cols-1 items-start gap-[14px]">
          <div className="flex min-w-0 flex-col gap-[14px]">
            <NomCard title="Працівник">
              <div className="grid grid-cols-2 gap-2.5">
                {text('name', 'Імʼя', { autoFocus: !employee })}
                {text('lastname', 'Прізвище')}
              </div>
              {text('title', 'Посада', { placeholder: 'Друкар' })}
              <div className="grid grid-cols-2 gap-2.5">
                {text('phone', 'Телефон', { type: 'tel', className: 'num' })}
                {text('email', 'E-mail', { type: 'email' })}
              </div>
              <Field label="Доступ у системі">
                <Select value={e.role} onValueChange={(r) => up({ role: r as Role })}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROLES.map((r) => (
                      <SelectItem key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </NomCard>
            {multi && (
              <NomCard title="Філії">
                <BranchField label="Основна філія" value={e.branchId} branches={data.branches} onChange={(id) => up({ branchId: id, extraBranchIds: e.extraBranchIds.filter((x) => x !== id) })} />
                <Field label="Також працює" plain>
                  <div className="flex flex-col gap-2">
                    {data.branches
                      .filter((b) => b.id !== e.branchId)
                      .map((b) => (
                        <label key={b.id} className="flex cursor-pointer items-center gap-2 text-sm">
                          <Checkbox checked={e.extraBranchIds.includes(b.id)} onCheckedChange={(on) => up({ extraBranchIds: on === true ? [...e.extraBranchIds, b.id] : e.extraBranchIds.filter((x) => x !== b.id) })} />
                          {b.name}
                        </label>
                      ))}
                  </div>
                </Field>
              </NomCard>
            )}
            <Absences value={e.absences} onChange={(absences) => up({ absences })} />
          </div>

          <div className="flex min-w-0 flex-col gap-[14px]">
            <NomCard title="Робочий час" actions={<span className="num text-[13px] font-normal text-muted-foreground">цей тиждень {formatMinutes(weekDays(ymd(now())).reduce((s, d) => s + hoursOf(e, d, data), 0))}</span>}>
              <Field label="У плані цеху" plain>
                <Segmented<PlanRole> ariaLabel="У плані цеху" value={e.plan} onChange={(plan) => up({ plan })} className="self-start" options={(['main', 'reserve', 'none'] as const).map((p) => ({ value: p, label: PLAN_LABEL[p] }))} />
              </Field>
              <div className="flex items-end gap-2">
                <Field label="Графік роботи" className="flex-1">
                  <Select value={e.scheduleId ?? NO_SCHEDULE} onValueChange={(v) => up({ scheduleId: v === NO_SCHEDULE ? null : v })}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {data.schedules.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                      <SelectItem value={NO_SCHEDULE}>Без графіка, лише зміни</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Button variant="outline" size="icon-lg" aria-label="Змінити графік" title="Змінити графік" disabled={!own} onClick={() => setSchedule('edit')}>
                  <Pencil />
                </Button>
                <Button variant="outline" size="icon-lg" aria-label="Створити графік" title="Створити графік" onClick={() => setSchedule('new')}>
                  <Plus />
                </Button>
              </div>
              {own && (
                <>
                  <span className="num text-[13px] text-muted-foreground">{ruleText(own.rule)}</span>
                  <Preview rule={own.rule} />
                </>
              )}
            </NomCard>
            <NomCard
              title="Інша робота"
              actions={<Switch aria-label="Є інша робота" checked={e.otherJob !== null} onCheckedChange={(on) => up({ otherJob: on ? (initial.otherJob ?? { rule: newRule(), travelMin: TRAVEL_MIN }) : null })} />}
              bodyClassName={e.otherJob ? undefined : 'hidden'}
            >
              {e.otherJob && (
                <>
                  <RuleEditor value={e.otherJob.rule} onChange={(rule) => up({ otherJob: { ...e.otherJob!, rule } })} />
                  <Field label="Дорога між роботами" className="w-[190px]">
                    <InputWithUnit unit="хв" inputMode="numeric" value={e.otherJob.travelMin} onChange={(x) => up({ otherJob: { ...e.otherJob!, travelMin: Number(x.target.value.replace(/\D/g, '')) } })} />
                  </Field>
                </>
              )}
            </NomCard>
            {employee && e.plan !== 'none' && <Skills id={employee.id} />}
          </div>
        </div>
      </div>
      {schedule && <ScheduleDialog schedule={schedule === 'edit' ? (own ?? null) : null} onClose={() => setSchedule(null)} onSaved={(s) => up({ scheduleId: s.id })} />}
      <Dialog open={blocker.state === 'blocked'} onOpenChange={(v) => !v && blocker.reset?.()}>
        <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
          <DialogTitle className="text-xl leading-7">Вийти без збереження?</DialogTitle>
          <DialogDescription>Зміни в картці «{fullName(e) || 'Новий працівник'}» буде втрачено.</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => blocker.reset?.()} autoFocus>
              Залишитись
            </Button>
            <Button variant="destructive" onClick={() => blocker.proceed?.()}>
              Вийти без збереження
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function Absences({ value, onChange }: { value: Absence[]; onChange: (a: Absence[]) => void }) {
  const today = ymd(now())
  const up = (id: string, p: Partial<Absence>) => onChange(value.map((a) => (a.id === id ? { ...a, ...p } : a)))
  return (
    <NomCard
      title="Відсутності"
      actions={
        <Button variant="ghost" size="sm" onClick={() => onChange([...value, { id: crypto.randomUUID(), type: 'vacation', from: today, to: today }])}>
          <Plus />
          Додати
        </Button>
      }
    >
      {!value.length && <span className="text-[13px] text-muted-foreground">Немає</span>}
      {value.map((a) => (
        <div key={a.id} className="grid grid-cols-[minmax(0,1fr)_132px_132px_32px] items-end gap-2">
          <Field label="Причина">
            <Select value={a.type} onValueChange={(t) => up(a.id, { type: t as AbsenceType })}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(ABSENCE_LABEL) as AbsenceType[]).map((t) => (
                  <SelectItem key={t} value={t}>
                    {ABSENCE_LABEL[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="З">
            <DateInput className="h-10 pr-1" ariaLabel="З" value={a.from} onChange={(v) => v && up(a.id, { from: v, to: v > a.to ? v : a.to })} />
          </Field>
          <Field label="По">
            <DateInput className="h-10 pr-1" ariaLabel="По" value={a.to} invalid={a.to < a.from} onChange={(v) => v && up(a.id, { to: v })} />
          </Field>
          <Button variant="ghost" size="icon-sm" className="mb-1" aria-label="Видалити відсутність" onClick={() => onChange(value.filter((x) => x.id !== a.id))}>
            <Trash2 />
          </Button>
        </div>
      ))}
    </NomCard>
  )
}

/** What the person does in the workshop: read-only, edited in «Операції й норми». */
function Skills({ id }: { id: string }) {
  const q = useWorkOps()
  return (
    <NomCard
      title="Що робить"
      actions={
        <Button variant="ghost" size="sm" asChild>
          <Link to="/system/employees?tab=ops">
            <Pencil />
            Операції й норми
          </Link>
        </Button>
      }
    >
      {!q.data && <Skeleton className="h-24" />}
      {q.data &&
        KINDS.map((k) => {
          const ops = q.data.filter((o) => o.kind === k)
          const names = (level: 'main' | 'backup') => [...new Set(ops.filter((o) => o.people[id] === level).map((o) => (o.kind === 'print' || o.kind === 'cut' ? (o.machineName ?? o.name) : o.name)))]
          const main = names('main')
          const backup = names('backup').filter((n) => !main.includes(n))
          if (!main.length && !backup.length) return null
          return (
            <div key={k} className="grid grid-cols-[120px_minmax(0,1fr)] gap-3 text-[13px] leading-[18px]">
              <span className="flex h-[18px] items-center gap-2 font-medium">
                <i className="size-2.5 rounded-[2px]" style={{ background: KIND_COLOR[k] }} />
                {KIND_LABEL[k]}
              </span>
              <span>
                {main.join(', ')}
                {backup.length > 0 && <span className="text-muted-foreground">{`${main.length ? ' · ' : ''}підміна: ${backup.join(', ')}`}</span>}
              </span>
            </div>
          )
        })}
    </NomCard>
  )
}
