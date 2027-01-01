import { CircleAlert, Plus, RefreshCw } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router'

import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useBranchScope } from '@/features/branches/scope'
import { branchHours, isAbsent, isoDay, shiftOf, ymd } from '@/features/production/model/calendar'
import { now } from '@/lib/clock'
import { formatMinutes, plural } from '@/lib/format'
import { roleNames } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { rowPress } from '@/lib/rowPress'
import { usePhone } from '@/lib/usePhone'

import { type EmployeesState, useEmployees } from './api'
import { hoursOf, weekDays } from './hours'
import { OpsTab } from './OpsTab'
import { SchedulesTab } from './SchedulesTab'
import { ShiftsTab } from './ShiftsTab'
import { ABSENCE_LABEL, fullName, initials, PLAN_CLASS, PLAN_LABEL } from './view'

const TABS = [
  { value: 'people', label: 'Працівники' },
  { value: 'shifts', label: 'Зміни' },
  { value: 'schedules', label: 'Графіки роботи' },
  { value: 'ops', label: 'Операції й норми' },
] as const
type Tab = (typeof TABS)[number]['value']

/** Система → Працівники (Emp-List, Emp-Shifts, Emp-Schedules, Emp-Ops). */
export function EmployeesPage() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t.value === params.get('tab'))?.value ?? 'people'
  const q = useEmployees()
  const tabs = <Segmented<Tab> ariaLabel="Розділ" value={tab} onChange={(v) => setParams(v === 'people' ? {} : { tab: v }, { replace: true })} options={[...TABS]} className="[&>button]:h-8" />
  if (q.isError)
    return (
      <section className="flex flex-1 rounded-lg border bg-card">
        <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Не вдалося завантажити працівників">
          <Button onClick={() => void q.refetch()}>
            <RefreshCw />
            Спробувати ще раз
          </Button>
        </StateBlock>
      </section>
    )
  if (!q.data) return <Skeleton className="h-[360px] rounded-lg" />
  if (tab === 'shifts') return <ShiftsTab data={q.data} tabs={tabs} />
  if (tab === 'schedules') return <SchedulesTab data={q.data} tabs={tabs} />
  if (tab === 'ops') return <OpsTab data={q.data} tabs={tabs} />
  return <People data={q.data} tabs={tabs} />
}

const th = 'sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-left text-[13px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground'

function People({ data, tabs }: { data: EmployeesState; tabs: React.ReactNode }) {
  const phone = usePhone()
  const navigate = useNavigate()
  const today = ymd(now())
  const week = weekDays(today)
  const { showBranch, multi, nameOf } = useBranchScope()
  const scheduleName = (id: string | null) => data.schedules.find((s) => s.id === id)?.name
  return (
    <>
      <div className="flex min-h-9 items-center gap-2 phone:flex-wrap">
        <Button size="main" onClick={() => navigate('/system/employees/new')}>
          <Plus />
          Додати працівника
        </Button>
        <div className="ml-auto min-w-0 phone:ml-0 phone:max-w-full">{tabs}</div>
      </div>
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="tbl mob-list w-full table-fixed border-collapse text-[13px]">
            <colgroup>
              <col />
              {showBranch && <col style={{ width: 128 }} />}
              <col style={{ width: showBranch ? 156 : 184 }} />
              <col style={{ width: showBranch ? 108 : 124 }} />
              <col style={{ width: showBranch ? 116 : 124 }} />
              <col style={{ width: showBranch ? 188 : 196 }} />
              <col style={{ width: showBranch ? 108 : 116 }} />
              <col style={{ width: 116 }} />
            </colgroup>
            <thead>
              <tr>
                {['Працівник', ...(showBranch ? ['Філія'] : []), 'Посада', 'Доступ', 'У плані цеху', 'Графік', 'Цей тиждень', 'Сьогодні'].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.employees.map((e) => {
                const absent = isAbsent(e, today)
                const shift = shiftOf(e, today, data)
                const open = () => navigate(`/system/employees/${e.id}`)
                return (
                  <tr key={e.id} onDoubleClick={open} {...rowPress(phone, () => undefined, open)} className="h-[53px] [&>td]:border-b [&>td]:px-3 [&>td]:align-middle hover:[&>td]:bg-accent/60">
                    <td className="m-l1">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span aria-hidden className="grid size-9 flex-none place-items-center rounded-full bg-primary/12 text-xs font-semibold text-primary">
                          {initials(e)}
                        </span>
                        <span className="flex min-w-0 flex-col">
                          <button type="button" onClick={open} className="cursor-pointer truncate border-none bg-transparent p-0 text-left text-sm leading-5 font-medium hover:underline">
                            {fullName(e)}
                          </button>
                          <span className="num truncate text-xs leading-4 text-muted-foreground">{e.phone}</span>
                        </span>
                      </span>
                    </td>
                    {showBranch && (
                      <td>
                        <span className="block truncate">{nameOf(e.branchId)}</span>
                        {e.extraBranchIds.length > 0 && <span className="block truncate text-xs leading-4 text-muted-foreground">також {e.extraBranchIds.map(nameOf).join(', ')}</span>}
                      </td>
                    )}
                    <td className="m-l2 truncate">{e.title}</td>
                    <td className="text-muted-foreground">{e.access?.enabled === false ? 'Вимкнено' : roleNames(e.roles)}</td>
                    <td className="m-r1">
                      <span className={cn('inline-flex h-5 items-center rounded-[4px] px-1.5 text-xs font-medium whitespace-nowrap', PLAN_CLASS[e.plan])}>{PLAN_LABEL[e.plan]}</span>
                    </td>
                    <td className="truncate">{scheduleName(e.scheduleId) ?? <span className="text-muted-foreground">{e.otherJob ? 'За змінами, є інша робота' : 'За змінами'}</span>}</td>
                    <td className="num">{formatMinutes(week.reduce((s, d) => s + hoursOf(e, d, data), 0))}</td>
                    <td className="num m-r2">{absent ? <span className="text-warning">{ABSENCE_LABEL[absent.type]}</span> : shift ? (
                      <>
                        {shift.start}–{shift.end}
                        {multi && shift.branchId !== e.branchId && <span className="block truncate text-xs leading-4 text-muted-foreground">{nameOf(shift.branchId)}</span>}
                      </>
                    ) : <span className="text-muted-foreground">{branchHours(data, e.branchId).days.includes(isoDay(today)) ? 'Не працює' : 'Вихідний'}</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <footer className="num flex h-12 flex-none items-center border-t px-4 text-[13px] text-muted-foreground">
          {data.employees.length} {plural(data.employees.length, ['працівник', 'працівники', 'працівників'])}
        </footer>
      </section>
    </>
  )
}
