import { LoaderCircle } from 'lucide-react'

import { formatInt } from '@/lib/format'

import type { BafJob } from './types'

/** how far the background work is */
export function JobCard({ job }: { job: Pick<BafJob, 'write' | 'done' | 'total'> }) {
  const saving = job.total > 0 && job.done >= job.total
  const title = saving ? (job.write ? 'Зберігаємо зміни' : 'Підсумовуємо зміни') : job.write ? 'Імпортуємо' : 'Перевіряємо зміни'
  const part = job.total ? Math.min(100, Math.round((job.done / job.total) * 100)) : 0
  return (
    <section aria-label={title} className="flex flex-none flex-col gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <LoaderCircle aria-hidden className="size-4 animate-spin text-muted-foreground" />
        <span className="font-semibold">{title}</span>
        <span className="num ml-auto text-muted-foreground">
          {formatInt(job.done)} з {formatInt(job.total)}
        </span>
      </div>
      <div role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={part} className="h-2 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${part}%` }} />
      </div>
      {job.write && <p className="m-0 text-[13px] text-muted-foreground">Можна перейти в інший розділ: імпорт триватиме.</p>}
    </section>
  )
}
