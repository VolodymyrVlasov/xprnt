import { Power } from 'lucide-react'

import { FormDialog } from '@/components/shared/FormDialog'
import { Skeleton } from '@/components/ui/skeleton'
import { attempt } from '@/features/money/form'
import { Note } from '@/features/money/parts'
import { formatInt } from '@/lib/format'

import { useModuleImpact, useSwitchModule } from './api'
import type { SystemModule } from './contract'

const Lines = ({ title, items }: { title: string; items: string[] }) => (
  <section aria-label={title} className="flex flex-col gap-1.5 text-sm">
    <span className="text-[13px] text-muted-foreground">{title}</span>
    {items.map((x) => (
      <span key={x}>{x}</span>
    ))}
  </section>
)

/** «Вимкнути …?» (Mod-Off): what goes away, what stays and how many open cases stop */
export function SwitchOff({ m, onClose }: { m: SystemModule; onClose: () => void }) {
  const q = useModuleImpact(m.id)
  const change = useSwitchModule()
  const i = q.data
  return (
    <FormDialog
      title={`Вимкнути «${m.name}»?`}
      width={480}
      onClose={onClose}
      action={{ label: 'Вимкнути', icon: <Power />, destructive: true, disabled: !i || Boolean(i.blocked), run: () => attempt('Не вимкнено')(change.mutateAsync({ id: m.id, enabled: false }), onClose) }}
    >
      {q.isError && <Note tone="bad">Не вдалося дізнатися наслідки</Note>}
      {q.isPending && <Skeleton className="h-40" />}
      {i && (
        <>
          {i.blocked && <Note tone="bad">{i.blocked}</Note>}
          {i.waiting && (
            <Note tone="warn">
              <span>
                <b className="num mr-1.5">{formatInt(i.waiting.count)}</b>
                {i.waiting.text}
              </span>
            </Note>
          )}
          <Lines title="Зникне" items={i.hides} />
          <Lines title="Лишиться" items={i.keeps} />
        </>
      )}
    </FormDialog>
  )
}
