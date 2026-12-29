import { TriangleAlert } from 'lucide-react'
import { Fragment, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { InputWithUnit } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import type { SkillLevel, WorkOp } from '@/features/production/types'
import { KIND_COLOR, KIND_LABEL, KINDS } from '@/features/production/view'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'

import { type EmployeesState, type OpNormInput, useMachines, useSaveOps, useWorkOps } from './api'

const th = 'sticky top-0 z-[2] h-10 border-b bg-muted px-3 text-left text-[13px] leading-[18px] font-medium whitespace-nowrap text-muted-foreground'
/** no machine: the work is done by hand */
const BY_HAND = 'none'
const LEVELS: (SkillLevel | null)[] = [null, 'main', 'backup']
const LEVEL_LABEL = { main: 'Виконує', backup: 'Підміна' } as const

/** «Операції й норми» (Emp-Ops): how long an operation takes and who does it. Rows come from the nomenclature and the machines. */
export function OpsTab({ data, tabs }: { data: EmployeesState; tabs: React.ReactNode }) {
  const q = useWorkOps()
  const machines = useMachines()
  const save = useSaveOps()
  const [draft, setDraft] = useState<Record<string, OpNormInput>>({})
  const people = data.employees.filter((e) => e.plan !== 'none')
  const valueOf = (o: WorkOp): OpNormInput => draft[o.key] ?? { key: o.key, setupMin: o.setupMin, perHour: o.perHour, people: o.people, ...(o.key.startsWith('nom:') ? { machineId: o.machineId } : {}) }
  const up = (o: WorkOp, p: Partial<OpNormInput>) =>
    setDraft((d) => {
      const next = { ...valueOf(o), ...p }
      const same = next.setupMin === o.setupMin && next.perHour === o.perHour && (next.machineId === undefined || next.machineId === o.machineId) && people.every((e) => next.people[e.id] === o.people[e.id])
      const { [o.key]: _, ...rest } = d
      return same ? rest : { ...rest, [o.key]: next }
    })
  // the chosen branch may not have the machine: its name is with the operation
  const machineLabel = (o: WorkOp, id: string | null) => {
    if (!id) return '—'
    const m = machines.data?.find((x) => x.id === id)
    const name = m ? m.shortName || m.name : id === o.machineId ? o.machineName : ''
    return (m ? m.status === 'repair' : id === o.machineId && o.broken) ? `${name} · ремонт` : name
  }
  const changed = Object.values(draft)
  const submit = () =>
    save.mutate(changed, {
      onSuccess: () => {
        setDraft({})
        toast.success('Норми збережено', { description: 'Графік робіт перераховано' })
      },
      onError: (e) => toast.error('Норми не збережено', { description: e instanceof ApiError ? e.detail : undefined }),
    })
  return (
    <>
      <div className="flex min-h-9 items-center gap-2">
        <Button disabled={!changed.length || save.isPending} onClick={submit}>
          Зберегти
        </Button>
        {changed.length > 0 && (
          <Button variant="outline" onClick={() => setDraft({})}>
            Скасувати
          </Button>
        )}
        <div className="ml-auto">{tabs}</div>
      </div>
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
        {!q.data ? (
          <Skeleton className="m-4 h-[300px]" />
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="tbl w-full table-fixed border-collapse text-[13px]">
              <colgroup>
                <col />
                <col style={{ width: 148 }} />
                <col style={{ width: 116 }} />
                <col style={{ width: 150 }} />
                {people.map((e) => (
                  <col key={e.id} style={{ width: 108 }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th className={th}>Операція</th>
                  <th className={th}>Машина</th>
                  <th className={th}>Підготовка</th>
                  <th className={th}>Швидкість</th>
                  {people.map((e) => (
                    <th key={e.id} className={cn(th, 'truncate text-center')}>
                      {e.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {KINDS.map((k) => {
                  const ops = q.data.filter((o) => o.kind === k)
                  if (!ops.length) return null
                  return (
                    <Fragment key={k}>
                      <tr>
                        <td colSpan={4 + people.length} className="h-8 border-b bg-muted/50 px-3 text-xs font-semibold">
                          <span className="flex items-center gap-2">
                            <i className="size-2.5 rounded-[2px]" style={{ background: KIND_COLOR[k] }} />
                            {KIND_LABEL[k]}
                          </span>
                        </td>
                      </tr>
                      {ops.map((o) => {
                        const v = valueOf(o)
                        const nobody = !people.some((e) => v.people[e.id])
                        return (
                          <tr key={o.key} className="h-[53px] [&>td]:border-b [&>td]:px-3 [&>td]:align-middle">
                            <td>
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate text-sm" title={o.name}>
                                  {o.name}
                                </span>
                                {nobody && (
                                  <span title="Немає виконавця: операцію не можна запланувати" className="flex-none text-warning">
                                    <TriangleAlert className="size-4" aria-label="Немає виконавця" />
                                  </span>
                                )}
                              </span>
                            </td>
                            <td className={cn('truncate', o.broken ? 'text-destructive' : 'text-muted-foreground')} title={o.broken ? 'Машина в ремонті' : undefined}>
                              {v.machineId === undefined ? (
                                <>
                                  {o.machineName ?? '—'}
                                  {o.broken && ' · ремонт'}
                                </>
                              ) : (
                                <Select value={v.machineId ?? BY_HAND} onValueChange={(id) => up(o, { machineId: id === BY_HAND ? null : id })}>
                                  <SelectTrigger aria-label={`${o.name}: машина`} className="w-full">
                                    <SelectValue>{machineLabel(o, v.machineId)}</SelectValue>
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value={BY_HAND}>—</SelectItem>
                                    {(machines.data ?? []).map((m) => (
                                      <SelectItem key={m.id} value={m.id}>
                                        {m.shortName || m.name}
                                        {m.status === 'repair' && ' · ремонт'}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              )}
                            </td>
                            <td>
                              <InputWithUnit aria-label={`${o.name}: підготовка`} unit="хв" inputMode="numeric" className="pr-10" value={v.setupMin} onChange={(e) => up(o, { setupMin: Number(e.target.value.replace(/\D/g, '')) })} />
                            </td>
                            <td>
                              <InputWithUnit aria-label={`${o.name}: швидкість`} unit={`${o.unit}/год`} inputMode="numeric" placeholder="—" className="pr-[84px]" value={v.perHour ?? ''} onChange={(e) => up(o, { perHour: Number(e.target.value.replace(/\D/g, '')) || null })} />
                            </td>
                            {people.map((e) => {
                              const level = v.people[e.id] ?? null
                              const next = LEVELS[(LEVELS.indexOf(level) + 1) % LEVELS.length]
                              return (
                                <td key={e.id} className="text-center">
                                  <button
                                    type="button"
                                    aria-label={`${o.name}, ${e.name}: ${level ? LEVEL_LABEL[level] : 'не виконує'}`}
                                    onClick={() => {
                                      const { [e.id]: _, ...rest } = v.people
                                      up(o, { people: next ? { ...rest, [e.id]: next } : rest })
                                    }}
                                    className={cn('h-7 w-[76px] cursor-pointer rounded-md border text-xs font-medium hover:brightness-95 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none', level === 'main' ? 'border-transparent bg-success-soft text-success' : level === 'backup' ? 'border-transparent bg-info-soft text-info' : 'bg-background text-muted-foreground')}
                                  >
                                    {level ? LEVEL_LABEL[level] : '—'}
                                  </button>
                                </td>
                              )
                            })}
                          </tr>
                        )
                      })}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
