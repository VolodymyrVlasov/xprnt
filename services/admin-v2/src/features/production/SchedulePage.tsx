import { addDays, format, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight, CircleAlert, RefreshCw, Settings2, TriangleAlert } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Link } from 'react-router'

import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useRole } from '@/features/auth/authStore'
import { now } from '@/lib/clock'
import { formatMinutes } from '@/lib/format'
import { cn } from '@/lib/utils'

import { usePlan } from './api'
import { daysBetween, isoDay, ymd } from './model/calendar'
import { machineRows, peopleRows } from './rows'
import { SettingsDialog } from './SettingsDialog'
import { TaskCard } from './TaskCard'
import { PlanLegend, Timeline, WeekLoad } from './Timeline'
import type { BranchPlan, Ymd } from './types'
import { dayLabel, loadOf, percent, whenLabel } from './view'

type Scope = 'day' | 'week'
const plus = (day: Ymd, n: number) => ymd(addDays(parseISO(day), n))

/** Цех → Графік робіт (Report-Schedule): who does what and when, orders of the queue with their ready time. */
export function SchedulePage() {
  const admin = useRole() === 'admin'
  const today = ymd(now())
  const [scope, setScope] = useState<Scope>('day')
  const [by, setBy] = useState<'people' | 'machines'>('people')
  const [day, setDay] = useState(today)
  const [settings, setSettings] = useState(false)
  const monday = plus(day, 1 - isoDay(day))
  const q = usePlan(monday, plus(monday, 6))
  const plans = q.data?.plans
  const step = scope === 'day' ? 1 : 7
  const daysOf = (plan: BranchPlan) => daysBetween(monday, plus(monday, 6)).filter((d) => plan.branch.days.includes(isoDay(d)))
  const several = (plans?.length ?? 0) > 1
  const open = (d: Ymd) => {
    setDay(d)
    setScope('day')
  }
  return (
    <>
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => setDay(today)} disabled={scope === 'day' ? day === today : monday === plus(today, 1 - isoDay(today))}>
          Сьогодні
        </Button>
        <Button variant="outline" size="icon" aria-label={scope === 'day' ? 'Попередній день' : 'Попередній тиждень'} onClick={() => setDay(plus(day, -step))}>
          <ChevronLeft />
        </Button>
        <Button variant="outline" size="icon" aria-label={scope === 'day' ? 'Наступний день' : 'Наступний тиждень'} onClick={() => setDay(plus(day, step))}>
          <ChevronRight />
        </Button>
        <span className="num px-1 text-sm font-semibold">{scope === 'day' ? `${dayLabel(day)}.${day.slice(0, 4)}` : `${format(parseISO(monday), 'dd.MM')}–${format(parseISO(plus(monday, 6)), 'dd.MM.yyyy')}`}</span>
        <div className="ml-auto flex items-center gap-2">
          {scope === 'day' && (
            <Segmented
              ariaLabel="Рядки графіка"
              value={by}
              onChange={setBy}
              options={[
                { value: 'people', label: 'Люди' },
                { value: 'machines', label: 'Обладнання' },
              ]}
            />
          )}
          <Segmented
            ariaLabel="Масштаб"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'day', label: 'День' },
              { value: 'week', label: 'Тиждень' },
            ]}
          />
          {admin && (
            <Button variant="outline" onClick={() => setSettings(true)}>
              <Settings2 />
              Налаштування розрахунку
            </Button>
          )}
        </div>
      </div>
      {q.isError ? (
        <section className="flex flex-1 rounded-lg border bg-card">
          <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Не вдалося завантажити графік">
            <Button onClick={() => void q.refetch()}>
              <RefreshCw />
              Спробувати ще раз
            </Button>
          </StateBlock>
        </section>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px] phone:grid-cols-1 phone:flex-none gap-[14px]">
          <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-card">
            <header className="card-head">
              <h2 className="m-0 min-w-0 flex-1 text-sm leading-5 font-semibold">{scope === 'day' ? (by === 'people' ? 'Люди' : 'Обладнання') : 'Завантаження тижня'}</h2>
              {!several && plans?.[0] && <Load plan={plans[0]} days={scope === 'day' ? [day] : daysOf(plans[0])} />}
            </header>
            <div className="min-h-0 flex-1 overflow-auto p-4">
              {!plans && <Skeleton className="h-[260px]" />}
              {plans?.length === 0 && <StateBlock icon={<Settings2 />} title="У філії немає цеху" />}
              <div className="flex flex-col gap-6">
                {plans?.map((plan) => (
                  <section key={plan.branchId} aria-label={several ? plan.name : undefined} className="flex flex-col gap-2.5">
                    {several && (
                      <header className="flex items-center gap-3">
                        <h3 className="m-0 min-w-0 flex-1 truncate text-sm leading-5 font-semibold">{plan.name}</h3>
                        <Load plan={plan} days={scope === 'day' ? [day] : daysOf(plan)} />
                      </header>
                    )}
                    {scope === 'week' ? <WeekLoad plan={plan} days={daysOf(plan)} onDay={open} /> : <Day plan={plan} day={day} by={by} canEdit={admin} />}
                  </section>
                ))}
              </div>
            </div>
            <footer className="flex min-h-12 flex-none items-center border-t px-4">
              <PlanLegend week={scope === 'week'} />
            </footer>
          </section>
          <Queue plans={plans} />
        </div>
      )}
      <SettingsDialog open={settings} branches={(plans ?? []).map((p) => ({ id: p.branchId, name: p.name }))} onOpenChange={setSettings} />
    </>
  )
}

function Day({ plan, day, by, canEdit }: { plan: BranchPlan; day: Ymd; by: 'people' | 'machines'; canEdit: boolean }) {
  const rows = by === 'people' ? peopleRows(plan, day) : machineRows(plan, day)
  if (!rows.length) return <StateBlock icon={<Settings2 />} title="На цей день роботи немає" />
  return <Timeline rows={rows} branch={plan.branch} day={day} renderTask={(t) => <TaskCard task={t} people={plan.people} canEdit={canEdit} />} />
}

function Load({ plan, days }: { plan: BranchPlan; days: Ymd[] }) {
  // the reserve counts only when it has work
  const people = plan.people.filter((p) => p.plan === 'main' || plan.tasks.some((t) => t.employeeId === p.id))
  const sum = people.flatMap((p) => days.map((d) => loadOf(p, plan.tasks, d))).reduce((a, b) => ({ busy: a.busy + b.busy, work: a.work + b.work, free: a.free + b.free }), { busy: 0, work: 0, free: 0 })
  return (
    <span className="num flex gap-4 text-[13px] font-normal text-muted-foreground">
      <span>
        Завантаження <b className="font-semibold text-foreground">{percent(sum.busy, sum.work)} %</b>
      </span>
      <span>
        Вільно <b className="font-semibold text-foreground">{formatMinutes(sum.free)}</b>
      </span>
    </span>
  )
}

const chip = 'inline-flex h-5 flex-none items-center rounded-[4px] px-1.5 text-xs font-medium whitespace-nowrap'

/** Orders in work with the end of the work against the deadline; what cannot be planned is on the top. */
function Queue({ plans }: { plans: BranchPlan[] | undefined }) {
  const today = ymd(now())
  const all = plans ?? []
  const several = all.length > 1
  return (
    <aside aria-label="Черга замовлень" className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
      <header className="card-head">
        <h2 className="m-0 flex-1 text-sm leading-5 font-semibold">Черга</h2>
        <span className="num text-[13px] font-normal text-muted-foreground">{all.reduce((n, p) => n + p.orders.length, 0)}</span>
      </header>
      <ul className="m-0 min-h-0 flex-1 list-none divide-y overflow-auto p-0">
        {!plans && Array.from({ length: 5 }, (_, i) => <li key={i} className="px-4 py-3"><Skeleton className="h-9" /></li>)}
        {all.map((plan) => (
          <Fragment key={plan.branchId}>
            {several && (plan.blocked.length > 0 || plan.orders.length > 0) && <li className="num flex justify-between bg-muted/50 px-4 py-1.5 text-xs leading-4 font-semibold">{plan.name} <span className="font-normal text-muted-foreground">{plan.orders.length}</span></li>}
        {plan.blocked.map((b) => (
          <li key={`${b.order}:${b.item}:${b.opName}`} className="flex gap-2 bg-warning-soft px-4 py-2.5 text-[13px] leading-[18px]">
            <TriangleAlert className="mt-px size-4 flex-none text-warning" />
            <span className="min-w-0">
              <Link to={`/orders/${b.order}`} className="num font-semibold text-foreground hover:underline">
                {b.order}
              </Link>{' '}
              · {b.opName}
              <span className="block text-xs leading-4 text-muted-foreground">{b.reason}</span>
            </span>
          </li>
        ))}
        {[...plan.orders].sort((a, b) => a.readyAt.localeCompare(b.readyAt)).map((o) => (
          <li key={o.order} className="flex flex-col gap-0.5 px-4 py-2.5">
            <span className="flex items-center gap-2">
              <Link to={`/orders/${o.order}`} className="num flex-none text-sm leading-5 font-semibold text-foreground hover:underline">
                {o.order}
              </Link>
              <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{o.client}</span>
              <span className={cn(chip, o.lateMin ? 'bg-destructive-soft text-destructive' : o.tight ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success')}>{o.lateMin ? 'Запізнюється' : o.tight ? 'Впритул' : 'Встигаємо'}</span>
            </span>
            <span className="num flex justify-between gap-2 text-xs leading-4 text-muted-foreground">
              <span>зробимо {whenLabel(o.readyAt, today)}</span>
              {o.deadline && <span className="whitespace-nowrap">до {format(new Date(o.deadline), 'dd.MM HH:mm')}</span>}
            </span>
          </li>
        ))}
          </Fragment>
        ))}
      </ul>
    </aside>
  )
}
