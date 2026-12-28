import { addDays, parseISO } from 'date-fns'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { Segmented } from '@/components/shared/Segmented'
import { usePlan } from '@/features/production/api'
import { daysBetween, isoDay, ymd } from '@/features/production/model/calendar'
import { peopleRows } from '@/features/production/rows'
import { TaskCard } from '@/features/production/TaskCard'
import { PlanLegend, Timeline, WeekLoad } from '@/features/production/Timeline'
import { now } from '@/lib/clock'

import { WIDGETS } from '../widgetRegistry'
import type { WidgetProps } from './types'
import { WidgetCard, WidgetError, WidgetSkeleton } from './WidgetCard'

type Scope = 'day' | 'week'

/** Widget-Schedule: the compact «Графік робіт» of today or of this week. */
export function ScheduleWidget({ w, edit, initialScope }: WidgetProps & { initialScope: Scope }) {
  const [scope, setScope] = useState<Scope>(initialScope)
  const today = ymd(now())
  const monday = ymd(addDays(parseISO(today), 1 - isoDay(today)))
  const sunday = ymd(addDays(parseISO(monday), 6))
  const q = usePlan(monday, sunday)
  const navigate = useNavigate()

  return (
    <WidgetCard
      w={w}
      edit={edit}
      icon={WIDGETS.schedule.icon}
      title="Графік виробництва"
      titleId={initialScope === 'day' ? 'w-sch' : 'w-sch2'}
      action="Графік робіт"
      onAction={() => navigate('/production/schedule')}
      controls={
        <Segmented
          ariaLabel="Масштаб"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'day', label: 'День' },
            { value: 'week', label: 'Тиждень' },
          ]}
        />
      }
    >
      {q.isError ? (
        <WidgetError error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <WidgetSkeleton rows={4} height={36} />
      ) : (
        <>
          {q.data.plans.map((plan) => (
            <section key={plan.branchId} className="flex flex-col gap-1.5">
              {q.data.plans.length > 1 && <h3 className="m-0 text-xs leading-4 font-semibold">{plan.name}</h3>}
              {scope === 'day' ? (
                <Timeline compact rows={peopleRows(plan, today)} branch={plan.branch} day={today} renderTask={(t) => <TaskCard task={t} people={plan.people} canEdit={false} />} />
              ) : (
                <WeekLoad compact plan={plan} days={daysBetween(monday, sunday).filter((d) => plan.branch.days.includes(isoDay(d)))} />
              )}
            </section>
          ))}
          <PlanLegend week={scope === 'week'} />
        </>
      )}
    </WidgetCard>
  )
}
