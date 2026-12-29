import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { useDesignSettings } from '@/features/designer/api'
import { attempt } from '@/features/money/form'
import { Card } from '@/features/money/parts'
import { useDraft } from '@/features/settings/useDraft'

import { useRemoveProgram, useSaveProgram } from './api'
import { EmptyBar, ModuleBar } from './ModuleBar'
import { ParamFields } from './ParamFields'
import type { FileProgram, ModuleValues } from './types'

/** a program for files: where it is and its usual values */
export function ProgramCard({ p, onConnect, onRemoved }: { p: FileProgram; onConnect: () => void; onRemoved: () => void }) {
  const colors = useDesignSettings().data?.colors ?? []
  const save = useSaveProgram()
  const remove = useRemoveProgram()
  const d = useDraft<ModuleValues>(p.values)
  return (
    <>
      {p.params.length > 0 ? <ModuleBar name={p.name} dirty={d.dirty} save={() => save.mutateAsync({ id: p.id, values: d.value! })} reset={d.reset} /> : <EmptyBar />}
      <Card title="Підключення">
        <div className="flex items-center gap-4 p-4">
          <dl className="m-0 grid flex-1 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">Програма</dt>
            <dd className="num m-0 break-words">{p.source || 'Не підключено'}</dd>
            <dt className="text-muted-foreground">Версія</dt>
            <dd className="num m-0">{p.version || '—'}</dd>
          </dl>
          {!p.source && <Button onClick={onConnect}>Підключити</Button>}
          {!p.builtin && p.source && (
            <Button variant="ghost" disabled={remove.isPending} onClick={() => void attempt('Не прибрано')(remove.mutateAsync(p.id), () => (toast.success(`«${p.name}» прибрано`), onRemoved()))}>
              <Trash2 />
              Прибрати
            </Button>
          )}
        </div>
      </Card>
      {p.params.length > 0 && (
        <Card title="Типові значення">
          <div className="max-w-[520px] p-4">
            <ParamFields params={p.params} values={d.value!} colors={colors} onChange={(v) => d.up(() => v)} />
          </div>
        </Card>
      )}
    </>
  )
}
