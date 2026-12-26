import { format } from 'date-fns'
import { Check, ChevronLeft, CircleAlert, CircleX, Image, Printer, RefreshCw, TriangleAlert } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { formatInt } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useImposition, usePreflight } from './api'

const canRerun = (role: string) => role === 'prepress' || role === 'admin'

function ReportHead({ order, rerun, onRerun }: { order: string; rerun: string; onRerun: (() => void) | null }) {
  const navigate = useNavigate()
  return (
    <div className="flex min-h-9 flex-none items-center gap-2">
      <Button variant="ghost" onClick={() => navigate(`/orders/${order}/history`)}>
        <ChevronLeft />
        Хронологія {order}
      </Button>
      <div className="ml-auto flex gap-2">
        {onRerun && (
          <Button variant="outline" onClick={onRerun}>
            <RefreshCw />
            {rerun}
          </Button>
        )}
        <Button variant="outline" onClick={() => window.print()}>
          <Printer />
          Друк у PDF
        </Button>
      </div>
    </div>
  )
}

function Summary({ cells }: { cells: Array<[string, React.ReactNode]> }) {
  return (
    <section className="grid flex-none gap-6 rounded-lg border bg-card px-5 py-4" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
      {cells.map(([l, v]) => (
        <div key={l} className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs leading-4 text-muted-foreground">{l}</span>
          <span className="font-medium">{v}</span>
        </div>
      ))}
    </section>
  )
}

function Missing({ text }: { text: string }) {
  return (
    <section className="flex flex-1 rounded-lg border bg-card">
      <StateBlock className="flex-1" icon={<CircleAlert />} title={text} />
    </section>
  )
}

/** «Звіт префлайту» (/preflight/:id, Report-Preflight): summary, page preview, checks table, collapsed log. */
export function PreflightPage() {
  const { id = '' } = useParams()
  const q = usePreflight(decodeURIComponent(id))
  const role = useCurrentUser().role.role
  if (q.isError) return <Missing text="Звіт префлайту не знайдено" />
  const r = q.data
  return (
    <>
      <ReportHead order={r?.order ?? id.replace(/-\d+$/, '')} rerun="Перевірити ще раз" onRerun={canRerun(role) ? () => toast.success('Префлайт виконано повторно', { description: 'Без змін у результаті' }) : null} />
      {r ? (
        <Summary
          cells={[
            ['Файл', <span key="file" className="mono font-normal">{r.file}</span>],
            [
              'Результат',
              r.result === 'ok' ? (
                <span key="ok" className="flex items-center gap-1 text-success">
                  <Check className="size-4" />
                  Без помилок
                </span>
              ) : (
                <span key="warn" className="flex items-center gap-1 text-warning">
                  <TriangleAlert className="size-4" />
                  {r.checks.filter((c) => c.status !== 'ok').length} попередження
                </span>
              ),
            ],
            ['Профіль', r.profile],
            ['Виконано', `${format(new Date(r.started_at), 'dd.MM.yyyy HH:mm')} · ${(r.duration_ms / 1000).toFixed(1).replace('.', ',')} с`],
            ['Запуск', r.started_by],
          ]}
        />
      ) : (
        <Skeleton className="h-[76px] w-full" />
      )}
      <section className="grid min-h-0 flex-1 grid-cols-[316px_minmax(0,1fr)] overflow-hidden rounded-lg border bg-card">
        <div className="border-r p-4">
          <div className="flex h-full flex-col items-center gap-1 rounded-md border bg-muted pt-3 text-xs text-muted-foreground">
            <Image className="size-4" />
            Превʼю сторінки 1 з 1
          </div>
        </div>
        <div className="flex min-h-0 flex-col">
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="tbl w-full border-collapse text-sm">
              <thead>
                <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:h-10 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-left [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground">
                  <th>Перевірка</th>
                  <th>Очікується</th>
                  <th>Фактично</th>
                  <th>Результат</th>
                </tr>
              </thead>
              <tbody>
                {(r?.checks ?? []).map((c) => (
                  <tr key={c.name} className="[&>td]:h-[52px] [&>td]:border-b [&>td]:px-3">
                    <td className="font-medium">{c.name}</td>
                    <td className="text-muted-foreground">{c.expected}</td>
                    <td className="num">{c.actual}</td>
                    <td>
                      <span className={cn('flex items-center gap-1', c.status === 'ok' ? 'text-success' : c.status === 'warn' ? 'text-warning' : 'text-destructive')}>
                        {c.status === 'ok' ? <Check className="size-4" /> : c.status === 'warn' ? <TriangleAlert className="size-4" /> : <CircleX className="size-4" />}
                        {c.status === 'ok' ? 'Гаразд' : c.status === 'warn' ? 'Попередження' : 'Помилка'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r && <Log lines={r.log} />}
        </div>
      </section>
    </>
  )
}

function Log({ lines }: { lines: string[] }) {
  return (
    <details className="flex-none border-t px-4 py-2.5 text-[13px]">
      <summary className="cursor-pointer select-none">Лог виконання · {lines.length} рядків</summary>
      <pre className="mono mt-2 max-h-40 overflow-auto rounded-md bg-muted p-3 text-xs leading-5">{lines.join('\n')}</pre>
    </details>
  )
}

/** «Звіт імпозингу» (/imposition/:id, Report-Imposition): sheet scheme to scale, parameters, sheets count, log. */
export function ImpositionPage() {
  const { id = '' } = useParams()
  const q = useImposition(decodeURIComponent(id))
  const role = useCurrentUser().role.role
  if (q.isError) return <Missing text="Спуск для цього виробу ще не створено" />
  const r = q.data
  const scale = r ? Math.min(400 / r.sheet.w, 560 / r.sheet.h) : 1
  const cell = r ? { w: r.item_size.w + 2 * r.bleed, h: r.item_size.h + 2 * r.bleed } : { w: 0, h: 0 }
  return (
    <>
      <ReportHead order={r?.order ?? id.replace(/-\d+$/, '')} rerun="Перерахувати" onRerun={canRerun(role) ? () => toast.success('Спуск перераховано', { description: 'Розкладка без змін' }) : null} />
      {r ? (
        <Summary
          cells={[
            ['Виріб', `${r.item.split(',')[0]} ${r.item_size.w} × ${r.item_size.h} мм`],
            ['Спуск', `${r.per_sheet} шт / аркуш ${r.sheet.name}`],
            ['Аркушів', `${r.sheets - r.overs} + ${r.overs}`],
            ['Заповнення', `${String(r.utilization).replace('.', ',')} %`],
            ['Виконано', 'автоматично після «В роботу»'],
          ]}
        />
      ) : (
        <Skeleton className="h-[76px] w-full" />
      )}
      <section className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] overflow-hidden rounded-lg border bg-card">
        <div className="grid place-items-center overflow-auto bg-muted/60 p-4">
          {r && (
            <div className="flex flex-col gap-1">
              <span className="mono text-[11px] text-muted-foreground">
                {r.sheet.name} · {r.sheet.w} × {r.sheet.h} мм
              </span>
              <div className="relative border bg-white shadow-xs" style={{ width: r.sheet.w * scale, height: r.sheet.h * scale }}>
                <div
                  className="absolute border border-dashed border-muted-foreground/40"
                  style={{ left: ((r.sheet.w - r.printable.w) / 2) * scale, top: ((r.sheet.h - r.printable.h) / 2) * scale, width: r.printable.w * scale, height: r.printable.h * scale }}
                />
                <div
                  className="absolute grid"
                  style={{
                    left: ((r.sheet.w - r.layout.cols * cell.w) / 2) * scale,
                    top: ((r.sheet.h - r.layout.rows * cell.h) / 2) * scale,
                    gridTemplateColumns: `repeat(${r.layout.cols}, ${cell.w * scale}px)`,
                    gridAutoRows: `${cell.h * scale}px`,
                  }}
                >
                  {Array.from({ length: r.per_sheet }, (_, i) => (
                    <span key={i} className="num grid place-items-center border border-primary bg-primary/8 text-[10px] text-primary">
                      {i + 1}
                    </span>
                  ))}
                </div>
              </div>
              <span className="mono self-end text-[11px] text-muted-foreground">волокно ↕</span>
            </div>
          )}
        </div>
        <div className="flex min-h-0 flex-col overflow-auto border-l p-5">
          <span className="mb-2 text-base font-semibold">Параметри</span>
          {r &&
            (
              [
                ['Виріб', `${r.item.split(',')[0]} ${r.item_size.w} × ${r.item_size.h} мм${r.duplex ? ', 4+4' : ', 4+0'}`],
                ['Тираж', `${formatInt(r.qty)} шт`],
                ['Аркуш', `${r.sheet.name} ${r.sheet.w} × ${r.sheet.h} мм`],
                ['Поле друку', `${r.printable.w} × ${r.printable.h} мм (поля 5 мм)`],
                ['Вилети', `${r.bleed} мм з кожного боку → ${cell.w} × ${cell.h} мм`],
                ['Спуск', `${r.layout.cols} × ${r.layout.rows} = ${r.per_sheet} шт на аркуш, ${r.layout.rotated ? 'з поворотом' : 'без повороту'}`],
                ['Друк', r.duplex ? '4+4, звороток через бік' : '4+0'],
                ['Аркушів', `${r.sheets - r.overs} (${formatInt(r.qty)} / ${r.per_sheet}) + ${r.overs} технологічні = ${r.sheets}`],
                ['Заповнення аркуша', `${String(r.utilization).replace('.', ',')} %`],
                ['Машина', r.machine],
              ] as Array<[string, string]>
            ).map(([l, v]) => (
              <div key={l} className="flex items-start justify-between gap-4 border-b py-2.5 text-[13px]">
                <span className="text-muted-foreground">{l}</span>
                <span className="num text-right">{v}</span>
              </div>
            ))}
          {r && <Log lines={r.log} />}
        </div>
      </section>
    </>
  )
}
