import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import type { WorkSchedule } from '@/features/production/types'
import { ApiError } from '@/lib/api'

import { useSaveSchedule } from './api'
import { RuleEditor } from './RuleEditor'
import { newRule } from './view'

/** Create or change a schedule (Emp-Schedule-Edit). */
export function ScheduleDialog({ schedule, onClose, onSaved }: { schedule: WorkSchedule | null; onClose: () => void; onSaved?: (s: WorkSchedule) => void }) {
  const [initial] = useState<WorkSchedule>(() => schedule ?? { id: '', name: '', rule: newRule() })
  const [s, setS] = useState(initial)
  const save = useSaveSchedule()
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[calc(100vh-40px)] gap-5 overflow-auto sm:max-w-[620px]" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
        <DialogTitle>{schedule ? 'Графік роботи' : 'Новий графік роботи'}</DialogTitle>
        <DialogDescription className="sr-only">Дні й години, що повторюються</DialogDescription>
        <Field label="Назва">
          <Input value={s.name} placeholder="2 через 2" autoFocus={!schedule} onChange={(e) => setS({ ...s, name: e.target.value })} />
        </Field>
        <RuleEditor value={s.rule} onChange={(rule) => setS({ ...s, rule })} />
        <DialogFooter className="sm:flex-row sm:justify-start">
          <Button
            disabled={!s.name.trim() || save.isPending || JSON.stringify(s) === JSON.stringify(initial)}
            onClick={() =>
              save.mutate(s, {
                onSuccess: (saved) => {
                  toast.success(`Графік «${saved.name}» збережено`)
                  onSaved?.(saved)
                  onClose()
                },
                onError: (e) => toast.error('Графік не збережено', { description: e instanceof ApiError ? e.detail : undefined }),
              })
            }
          >
            Зберегти
          </Button>
          <Button variant="outline" onClick={onClose}>
            Скасувати
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
