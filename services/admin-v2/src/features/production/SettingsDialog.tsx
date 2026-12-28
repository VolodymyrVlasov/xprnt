import { useState } from 'react'
import { toast } from 'sonner'

import { TimeInput } from '@/components/shared/TimeInput'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { BranchField } from '@/features/branches/BranchField'
import { ApiError } from '@/lib/api'

import { type PlanSettingsForm, usePlanSettings, useSavePlanSettings } from './api'
import { WeekDays } from './WeekDays'

/** «Налаштування розрахунку»: hours of a branch and the rule of the ready time (Report-Schedule-Settings). */
export function SettingsDialog({ open, branches, onOpenChange }: { open: boolean; branches: { id: string; name: string }[]; onOpenChange: (v: boolean) => void }) {
  const [chosen, setChosen] = useState<string>()
  const branchId = branches.some((b) => b.id === chosen) ? chosen : branches[0]?.id
  const q = usePlanSettings(open, branchId)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 sm:max-w-[520px]" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
        <DialogTitle>Налаштування розрахунку</DialogTitle>
        <DialogDescription className="sr-only">Робочий день філії і правило часу готовності</DialogDescription>
        {branches.length > 1 && branchId && <BranchField value={branchId} branches={branches} onChange={setChosen} />}
        {q.data ? <Form key={`${q.data.branchId}:${q.dataUpdatedAt}`} value={q.data} onDone={() => onOpenChange(false)} /> : <Skeleton className="h-[380px]" />}
      </DialogContent>
    </Dialog>
  )
}

function Form({ value, onDone }: { value: PlanSettingsForm; onDone: () => void }) {
  const [s, setS] = useState(value)
  const save = useSavePlanSettings()
  const up = (p: Partial<PlanSettingsForm>) => setS((x) => ({ ...x, ...p }))
  const branch = (p: Partial<PlanSettingsForm['branch']>) => setS((x) => ({ ...x, branch: { ...x.branch, ...p } }))
  const time = (label: string, v: string, set: (v: string) => void) => (
    <Field label={label}>
      <TimeInput value={v} onChange={set} />
    </Field>
  )
  const minutes = (label: string, v: number, set: (v: number) => void) => (
    <Field label={label}>
      <InputWithUnit unit="хв" inputMode="numeric" value={v} onChange={(e) => set(Number(e.target.value.replace(/\D/g, '')))} />
    </Field>
  )
  return (
    <>
      <section className="flex flex-col gap-3">
        <h3 className="m-0 text-sm font-semibold">Робочий день філії</h3>
        <WeekDays value={s.branch.days} onChange={(days) => branch({ days })} />
        <div className="grid grid-cols-4 phone:grid-cols-2 gap-2.5">
          {time('Початок', s.branch.start, (start) => branch({ start }))}
          {time('Кінець', s.branch.end, (end) => branch({ end }))}
          {time('Обід о', s.branch.lunchStart, (lunchStart) => branch({ lunchStart }))}
          {minutes('Обід', s.branch.lunchMinutes, (lunchMinutes) => branch({ lunchMinutes }))}
        </div>
      </section>
      <section className="flex flex-col gap-3 border-t pt-4">
        <h3 className="m-0 text-sm font-semibold">Час готовності замовлення</h3>
        <div className="grid grid-cols-3 gap-2.5">
          {time('Оплата до', s.cutoff, (cutoff) => up({ cutoff }))}
          {time('Готово о', s.standardReady, (standardReady) => up({ standardReady }))}
          {minutes('Запас', s.bufferMin, (bufferMin) => up({ bufferMin }))}
        </div>
      </section>
      <section className="flex flex-col gap-3 border-t pt-4">
        <h3 className="m-0 text-sm font-semibold">Хто виконує</h3>
        <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
          Ставити роботу резерву в його зміни
          <Switch checked={s.useReserve} onCheckedChange={(useReserve) => up({ useReserve })} />
        </label>
        <div className="w-[220px]">{minutes('Підміна, якщо швидше на', s.backupGainMin, (backupGainMin) => up({ backupGainMin }))}</div>
      </section>
      <DialogFooter className="sm:flex-row sm:justify-start">
        <Button
          disabled={save.isPending || JSON.stringify(s) === JSON.stringify(value)}
          onClick={() =>
            save.mutate(s, {
              onSuccess: () => {
                toast.success('Графік перераховано')
                onDone()
              },
              onError: (e) => toast.error('Не вдалося зберегти', { description: e instanceof ApiError ? e.detail : undefined }),
            })
          }
        >
          Зберегти
        </Button>
        <Button variant="outline" onClick={onDone}>
          Скасувати
        </Button>
      </DialogFooter>
    </>
  )
}
