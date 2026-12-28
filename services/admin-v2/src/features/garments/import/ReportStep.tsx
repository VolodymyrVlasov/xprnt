import { Button } from '@/components/ui/button'

import { nextSide, PointsState } from '../PointsState'
import type { GarmentTemplate, ShirtSide } from '../types'
import { Chip } from './CheckStep'

export interface ReportRow {
  template: GarmentTemplate
  created: boolean
  /** sizes of the file */
  sizes: number
  estimated: number
}
const HEAD = ['Лекало', 'Результат', 'Розмірів', 'Оцінено мірок', 'Точки', '']

/** step 4: what is saved and what to do next with every template */
export function ReportStep({ rows, skipped, onOpen }: { rows: ReportRow[]; skipped: number; onOpen: (id: string, side: ShirtSide) => void }) {
  const created = rows.filter((r) => r.created).length
  return (
    <section aria-label="Звіт" className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
      <div className="min-h-0 overflow-auto">
        <table className="tbl w-full border-collapse text-sm">
          <thead>
            <tr>
              {HEAD.map((h) => (
                <th key={h} className="sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-left text-[13px] font-medium whitespace-nowrap text-muted-foreground">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ template: t, ...r }) => {
              const next = nextSide(t)
              return (
                <tr key={t.id} className="h-16 [&>td]:border-b [&>td]:px-3 [&>td]:py-1.5">
                  <td className="font-semibold">{t.name}</td>
                  <td>
                    <Chip className={r.created ? 'bg-success-soft text-success' : 'bg-muted text-muted-foreground'}>{r.created ? 'Створено' : 'Оновлено'}</Chip>
                  </td>
                  <td className="num">{r.sizes || '—'}</td>
                  <td className="num">{r.estimated || '—'}</td>
                  <td>
                    <PointsState template={t} />
                  </td>
                  <td className="text-right">
                    {next && (
                      <Button variant="outline" onClick={() => onOpen(t.id, next.side)}>
                        {next.photo ? 'Розставити точки' : next.side === 'back' ? 'Додати фото спини' : 'Додати фото'}
                      </Button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <footer role="status" className="num flex h-12 flex-none items-center border-t px-4 text-[13px] text-muted-foreground">
        Створено {created} · Оновлено {rows.length - created} · Пропущено {skipped}
      </footer>
    </section>
  )
}
