import { ArrowRight, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { DateInput } from '@/components/shared/DateInput'
import { TimeInput } from '@/components/shared/TimeInput'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ApiError } from '@/lib/api'
import { now } from '@/lib/clock'
import { formatMinutes } from '@/lib/format'

import { usePinTask } from './api'
import { ymd } from './model/calendar'
import { isoMinute } from './model/plan'
import type { PlanPerson, PlanTask, TaskMove, TaskPin } from './types'
import { dayLabel, dayOf, KIND_COLOR, KIND_LABEL, whenLabel } from './view'

/** Details of an operation; who does it and when can be changed until it starts (Report-Schedule-Task). */
export function TaskCard({ task: t, people }: { task: PlanTask; people: PlanPerson[] }) {
  const navigate = useNavigate()
  const pin = usePinTask()
  const first = t.segments[0]
  const last = t.segments.at(-1)!
  const [who, setWho] = useState(t.employeeId)
  const [day, setDay] = useState<string | null>(dayOf(first.start))
  const [time, setTime] = useState(first.start.slice(11, 16))
  const started = first.start <= isoMinute(now().getTime())
  // any employee may hand the work over (his decision of 31.12.2026)
  const editable = !started
  const start = `${day}T${time}`
  const moved = start !== first.start
  const dirty = who !== t.employeeId || moved
  const save = (p: TaskPin, done: string) => pin.mutate({ id: t.id, pin: p }, { onSuccess: () => toast.success(done), onError: (e) => toast.error('Графік не змінено', { description: e instanceof ApiError ? e.detail : undefined }) })
  const rows: [string, React.ReactNode][] = [
    ['Замовник', t.client],
    ...(t.item ? ([['Виріб', t.item]] as [string, React.ReactNode][]) : []),
    ['Обсяг', <span key="qty" className="num">{`${t.qty.toLocaleString('uk-UA', { maximumFractionDigits: 2 })} ${t.unit}`}</span>],
    ...(t.machineName ? ([['Машина', t.machineName]] as [string, React.ReactNode][]) : []),
    ['Час', <span key="time" className="num">{`${dayLabel(dayOf(first.start))}, ${first.start.slice(11)}–${dayOf(last.end) === dayOf(first.start) ? '' : `${dayLabel(dayOf(last.end))}, `}${last.end.slice(11)} · ${formatMinutes(t.minutes)}`}</span>],
    ...(t.deadline ? ([['Дедлайн', <span key="deadline" className="num">{whenLabel(isoMinute(new Date(t.deadline).getTime()), ymd(now()))}</span>]] as [string, React.ReactNode][]) : []),
    ...(editable ? [] : ([['Виконує', people.find((p) => p.id === t.employeeId)?.name ?? '—']] as [string, React.ReactNode][])),
  ]
  return (
    <div className="flex flex-col" style={{ '--field-bg': 'var(--popover)' } as React.CSSProperties}>
      <header className="flex items-center gap-2 border-b px-4 py-2.5">
        <i className="size-2.5 flex-none rounded-[2px]" style={{ background: KIND_COLOR[t.kind] }} />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
          {KIND_LABEL[t.kind]}
          {t.opName !== KIND_LABEL[t.kind] && ` · ${t.opName}`}
        </span>
        <Button variant="ghost" size="xs" onClick={() => navigate(`/orders/${t.order}`)}>
          <span className="num">{t.order}</span>
          <ArrowRight />
        </Button>
      </header>
      <dl className="m-0 grid grid-cols-[76px_minmax(0,1fr)] gap-x-3 gap-y-1 px-4 py-3 text-[13px] leading-[18px]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="m-0 min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
      {!editable && t.moved && (
        <div className="px-4 pb-3">
          <MovedLine moved={t.moved} />
        </div>
      )}
      {editable && (
        <div className="flex flex-col gap-3 border-t px-4 pt-2 pb-4">
          <Field label="Передати">
            <Select value={who} onValueChange={setWho}>
              <SelectTrigger className="w-full" aria-label="Передати">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {people.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {t.moved && <MovedLine moved={t.moved} />}
          </Field>
          <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2.5">
            <Field label="Не раніше">
              <DateInput className="h-10" value={day} onChange={setDay} ariaLabel="Не раніше, дата" />
            </Field>
            <Field label="Час">
              <TimeInput value={time} onChange={setTime} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button size="sm" disabled={!dirty || !day || pin.isPending} onClick={() => save({ employeeId: who, ...(moved ? { start } : {}) }, who === t.employeeId ? 'Графік перераховано' : `Роботу передано: ${people.find((p) => p.id === who)?.name ?? ''}`)}>
              Зберегти
            </Button>
            {t.pinned && (
              <Button size="sm" variant="outline" disabled={pin.isPending} onClick={() => save({}, 'Операцію повернуто в автоматичний план')}>
                <RotateCcw />
                Автоматично
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** «Передано: …»: who gave the work to this person and whose it was. */
const MovedLine = ({ moved }: { moved: TaskMove }) => (
  <span className="num text-xs leading-4 text-muted-foreground">
    Передано: {moved.by} · {whenLabel(moved.at, ymd(now()))}
    {moved.was && `, раніше ${moved.was}`}
  </span>
)
