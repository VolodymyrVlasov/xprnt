import { CircleAlert, Plus, Shirt, Upload } from 'lucide-react'
import { useNavigate } from 'react-router'

import { JournalFooter } from '@/components/shared/JournalFooter'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useSources } from '@/features/constructor/api'
import { changedText } from '@/features/constructor/changed'
import { ConstructorTabs } from '@/features/constructor/ConstructorTabs'
import { REAL_LAYOUTS } from '@/lib/env'

import { useGarmentTemplates } from './api'
import { thumbView } from './model/outline'
import { BASE_SIZE, baseSize, previewColors, SEX_ATTRIBUTE, garmentShape, sizeRange } from './model/template'
import { PointsState } from './PointsState'
import { ShirtView } from './ShirtView'

const HEAD = ['Лекало', 'Номенклатура', SEX_ATTRIBUTE, 'Розміри', `${BASE_SIZE}, мм`, 'Точки', 'Змінено']
const WIDTHS = [undefined, 184, 104, 92, 110, 164, 184]

/** Tpl-List: measurements of the shirts, one template per model */
export function GarmentListPage() {
  const navigate = useNavigate()
  const q = useGarmentTemplates()
  const { ix } = useSources(!REAL_LAYOUTS)
  const open = (id: string) => navigate(`/catalog/constructor/garments/${id}`)
  const ready = Boolean(q.data && ix)
  return (
    <>
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        <Button size="main" onClick={() => open('new')}>
          <Plus />
          Нове лекало
        </Button>
        <Button variant="outline" onClick={() => open('import')}>
          <Upload />
          Імпорт CSV
        </Button>
        <ConstructorTabs active="garments" />
      </div>
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card" aria-busy={!ready || undefined}>
        {q.isError ? (
          <StateBlock className="flex-1" tone="error" icon={<CircleAlert />} title="Не вдалося завантажити лекала">
            <Button variant="outline" onClick={() => void q.refetch()}>
              Спробувати ще раз
            </Button>
          </StateBlock>
        ) : q.data?.length === 0 ? (
          <StateBlock className="flex-1" icon={<Shirt />} title="Ще немає жодного лекала">
            <Button onClick={() => open('new')}>
              <Plus />
              Нове лекало
            </Button>
          </StateBlock>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="tbl w-full table-fixed [--tbl-min:1020px] border-collapse text-sm">
              <colgroup>
                {WIDTHS.map((width, i) => (
                  <col key={i} style={{ width }} />
                ))}
              </colgroup>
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
                {!ready
                  ? Array.from({ length: 4 }, (_, i) => (
                      <tr key={i} className="h-20 [&>td]:border-b [&>td]:px-3">
                        {HEAD.map((h) => (
                          <td key={h}>
                            <Skeleton className="h-3 w-3/4" />
                          </td>
                        ))}
                      </tr>
                    ))
                  : q.data!.map((t, i) => {
                      const group = ix!.groups.get(t.groupId)
                      const colors = previewColors(group?.swatches)
                      const m = baseSize(t)
                      const garment = garmentShape(t, m)
                      const link = Object.entries(t.attributes).flatMap(([k, v]) => (k === SEX_ATTRIBUTE ? [] : [v]))
                      return (
                        <tr key={t.id} onClick={() => open(t.id)} className="h-20 cursor-pointer hover:[&>td]:bg-accent/60 [&>td]:border-b [&>td]:px-3 [&>td]:py-1.5">
                          <td>
                            <span className="flex min-w-0 items-center gap-3.5">
                              <svg viewBox={thumbView(garment)} width={72} height={62} aria-hidden="true" className="flex-none rounded-md bg-muted">
                                <ShirtView thumb garment={garment} side="front" hex={colors[i % colors.length].hex} />
                              </svg>
                              <button type="button" className="cursor-pointer truncate border-none bg-transparent p-0 text-left font-semibold outline-none focus-visible:underline" onClick={(e) => (e.stopPropagation(), open(t.id))}>
                                {t.name}
                              </button>
                            </span>
                          </td>
                          <td className="truncate">{[group?.name ?? '—', ...link].join(' · ')}</td>
                          <td className="truncate">{t.attributes[SEX_ATTRIBUTE] ?? '—'}</td>
                          <td className="num">{sizeRange(t)}</td>
                          <td className="num">
                            {m.width} × {m.length}
                          </td>
                          <td>
                            <PointsState template={t} />
                          </td>
                          <td className="truncate text-muted-foreground">{changedText(t.updatedAt, t.updatedBy)}</td>
                        </tr>
                      )
                    })}
              </tbody>
            </table>
          </div>
        )}
        {!q.isError && <JournalFooter total={q.data?.length ?? 0} forms={['лекало', 'лекала', 'лекал']} loading={!ready} hasMore={false} onMore={() => undefined} />}
      </section>
    </>
  )
}
