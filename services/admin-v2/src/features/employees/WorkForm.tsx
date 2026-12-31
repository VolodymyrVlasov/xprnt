import { ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { DateInput } from '@/components/shared/DateInput'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useAuthStore, useRole } from '@/features/auth/authStore'
import { BranchField } from '@/features/branches/BranchField'
import { useBranchScope } from '@/features/branches/scope'
import { NomCard } from '@/features/nomenclature/parts'
import { ymd } from '@/features/production/model/calendar'
import type { Absence, AbsenceType, Employee, PlanRole } from '@/features/production/types'
import { now } from '@/lib/clock'
import { formatMinutes } from '@/lib/format'
import { ROLE_LABEL, ROLES, sortRoles } from '@/lib/permissions'
import { cn } from '@/lib/utils'

import { AccessCard } from './AccessCard'
import type { EmployeeDraft, EmployeesState } from './api'
import { hoursOf, weekDays } from './hours'
import { RuleEditor } from './RuleEditor'
import { ScheduleDialog } from './ScheduleDialog'
import { ABSENCE_LABEL, newRule, PLAN_LABEL } from './view'

/** the time of the last sign-in and the link change by themselves and must not reset the form */
export const draftOf = (e: Employee): EmployeeDraft => ({ ...e, access: { enabled: e.access?.enabled ?? true } })
/** only the admin gives rights and picks them; from others a new person gets the least */
export const blankEmployee = (data: EmployeesState, branchId: string | null, admin: boolean): EmployeeDraft => ({
  id: '', name: '', lastname: '', title: '', phone: '', email: '', role: 'postpress', roles: admin ? [] : ['postpress'], contactId: '', plan: 'main',
  scheduleId: data.schedules[0]?.id ?? null, otherJob: null, absences: [], branchId: branchId ?? '', extraBranchIds: [], access: { enabled: true },
})
/** what is not filled in; null — may be saved */
export const missingIn = (e: EmployeeDraft, multi: boolean): string | null =>
  !e.name.trim() || !e.lastname.trim() ? 'Вкажіть імʼя й прізвище' : !e.title.trim() ? 'Вкажіть посаду' : !e.roles.length ? 'Виберіть права доступу' : multi && !e.branchId ? 'Виберіть філію' : null
const TRAVEL_MIN = 60
const NO_SCHEDULE = 'none'

/** «Робота» of a card, its left side (Person-Work): the position, the rights, the sign-in, the time. `person` — the name and the contacts of a new one. */
export function WorkForm({ data, employee, value: e, onChange, person }: { data: EmployeesState; employee: Employee | null; value: EmployeeDraft; onChange: (p: Partial<EmployeeDraft>) => void; person?: React.ReactNode }) {
  const { multi } = useBranchScope()
  const admin = useRole() === 'admin'
  const me = useAuthStore((s) => s.user?.id) === employee?.id
  const [schedule, setSchedule] = useState<'new' | 'edit' | null>(null)
  const own = data.schedules.find((s) => s.id === e.scheduleId)
  const others = data.branches.filter((b) => b.id !== e.branchId)
  return (
    <div className="flex min-w-0 flex-col gap-[14px]">
      <NomCard title="Працівник">
        {person}
        <Field label="Посада">
          <Input value={e.title} aria-label="Посада" placeholder="Друкар" onChange={(x) => onChange({ title: x.target.value })} />
        </Field>
        <Field label="Права доступу" plain role="group" aria-label="Права доступу">
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-2">
            {ROLES.map((r) => (
              <label key={r} className="flex min-h-5 cursor-pointer items-center gap-2 text-[13px]">
                <Checkbox
                  checked={e.roles.includes(r)}
                  // nobody takes the panel away from themselves, and only the admin gives rights
                  disabled={!admin || (me && r === 'admin')}
                  onCheckedChange={(on) => {
                    const roles = sortRoles(on === true ? [...e.roles, r] : e.roles.filter((x) => x !== r))
                    onChange({ roles, role: roles[0] ?? e.role })
                  }}
                />
                {ROLE_LABEL[r]}
              </label>
            ))}
          </div>
        </Field>
        {multi && (
          <div className="grid grid-cols-2 gap-2.5">
            <BranchField label="Основна філія" value={e.branchId} branches={data.branches} onChange={(id) => onChange({ branchId: id, extraBranchIds: e.extraBranchIds.filter((x) => x !== id) })} />
            <Field label="Також працює">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" aria-label="Також працює" className="h-10 w-full justify-between border-input-soft px-3.5 font-normal">
                    <span className="truncate">{others.filter((b) => e.extraBranchIds.includes(b.id)).map((b) => b.name).join(', ') || 'Немає'}</span>
                    <ChevronDown className="text-muted-foreground" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  {others.map((b) => (
                    <DropdownMenuCheckboxItem key={b.id} checked={e.extraBranchIds.includes(b.id)} onSelect={(x) => x.preventDefault()} onCheckedChange={(on) => onChange({ extraBranchIds: on ? [...e.extraBranchIds, b.id] : e.extraBranchIds.filter((x) => x !== b.id) })}>
                      {b.name}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </Field>
          </div>
        )}
      </NomCard>
      {admin && <AccessCard employee={employee} enabled={e.access.enabled} onEnabled={(enabled) => onChange({ access: { enabled } })} />}
      <NomCard title="Робочий час" actions={<span className="num text-[13px] font-normal text-muted-foreground">цей тиждень {formatMinutes(weekDays(ymd(now())).reduce((s, d) => s + hoursOf({ ...e, access: null }, d, data), 0))}</span>}>
        <Field label="У плані цеху" plain>
          <Segmented<PlanRole> ariaLabel="У плані цеху" value={e.plan} onChange={(plan) => onChange({ plan })} className="self-start" options={(['main', 'reserve', 'none'] as const).map((p) => ({ value: p, label: PLAN_LABEL[p] }))} />
        </Field>
        <div className="flex items-end gap-2">
          <Field label="Графік роботи" className="flex-1">
            <Select value={e.scheduleId ?? NO_SCHEDULE} onValueChange={(v) => onChange({ scheduleId: v === NO_SCHEDULE ? null : v })}>
              <SelectTrigger className="w-full" aria-label="Графік роботи">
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
      </NomCard>
      <Absences value={e.absences} onChange={(absences) => onChange({ absences })} />
      <NomCard
        title="Інша робота"
        actions={<Switch className="mr-2" aria-label="Є інша робота" checked={e.otherJob !== null} onCheckedChange={(on) => onChange({ otherJob: on ? (employee?.otherJob ?? { rule: newRule(), travelMin: TRAVEL_MIN }) : null })} />}
        bodyClassName={cn(!e.otherJob && 'hidden')}
      >
        {e.otherJob && (
          <>
            <RuleEditor value={e.otherJob.rule} onChange={(rule) => onChange({ otherJob: { ...e.otherJob!, rule } })} />
            <Field label="Дорога між роботами" className="w-[190px]">
              <InputWithUnit unit="хв" inputMode="numeric" value={e.otherJob.travelMin} onChange={(x) => onChange({ otherJob: { ...e.otherJob!, travelMin: Number(x.target.value.replace(/\D/g, '')) } })} />
            </Field>
          </>
        )}
      </NomCard>
      {schedule && <ScheduleDialog schedule={schedule === 'edit' ? (own ?? null) : null} onClose={() => setSchedule(null)} onSaved={(s) => onChange({ scheduleId: s.id })} />}
    </div>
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
        <div key={a.id} className="grid grid-cols-[minmax(0,1fr)_132px_132px_32px] items-end gap-2 phone:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_32px] phone:[&>*:first-child]:col-span-3">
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
