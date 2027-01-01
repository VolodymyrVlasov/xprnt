import { CalendarClock, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import type { WorkSchedule } from '@/features/production/types'
import { ApiError } from '@/lib/api'

import { type EmployeesState, useDeleteSchedule } from './api'
import { Preview } from './RuleEditor'
import { ScheduleDialog } from './ScheduleDialog'
import { fullName, ruleText } from './view'

const th = 'sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-left text-[13px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground'

/** «Графіки роботи» (Emp-Schedules): repeating schedules, one may serve several people. */
export function SchedulesTab({ data, tabs }: { data: EmployeesState; tabs: React.ReactNode }) {
  const [edit, setEdit] = useState<WorkSchedule | 'new' | null>(null)
  const del = useDeleteSchedule()
  return (
    <>
      <div className="flex min-h-9 items-center gap-2">
        <Button size="main" onClick={() => setEdit('new')}>
          <Plus />
          Створити графік
        </Button>
        <div className="ml-auto">{tabs}</div>
      </div>
      <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
        <div className="min-h-0 overflow-auto">
          <table className="tbl w-full table-fixed border-collapse text-[13px]">
            <colgroup>
              <col style={{ width: 210 }} />
              <col style={{ width: 210 }} />
              <col />
              <col style={{ width: 100 }} />
            </colgroup>
            <thead>
              <tr>
                <th className={th}>Графік</th>
                <th className={th}>Хто працює</th>
                <th className={th}>Цей і наступний тиждень</th>
                <th className={th} aria-label="Дії" />
              </tr>
            </thead>
            <tbody>
              {data.schedules.map((s) => {
                const who = data.employees.filter((e) => e.scheduleId === s.id)
                return (
                  <tr key={s.id} onDoubleClick={() => setEdit(s)} className="[&>td]:border-b [&>td]:px-3 [&>td]:py-2.5 [&>td]:align-middle">
                    <td>
                      <span className="block truncate text-sm leading-5 font-medium">{s.name}</span>
                      <span className="num block text-xs leading-4 text-muted-foreground">{ruleText(s.rule)}</span>
                    </td>
                    <td>{who.map(fullName).join(', ') || <span className="text-muted-foreground">—</span>}</td>
                    <td>
                      <Preview rule={s.rule} />
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <Button variant="ghost" size="icon-sm" aria-label={`Змінити «${s.name}»`} title="Змінити" onClick={() => setEdit(s)}>
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Видалити «${s.name}»`}
                        title={who.length ? 'За цим графіком працюють люди' : 'Видалити'}
                        disabled={who.length > 0 || del.isPending}
                        onClick={() => del.mutate(s.id, { onSuccess: () => toast.success(`Графік «${s.name}» видалено`), onError: (e) => toast.error('Графік не видалено', { description: e instanceof ApiError ? e.detail : undefined }) })}
                      >
                        <Trash2 />
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!data.schedules.length && <StateBlock icon={<CalendarClock />} title="Графіків ще немає" />}
        </div>
      </section>
      {edit && <ScheduleDialog schedule={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  )
}
