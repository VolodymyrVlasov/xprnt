import { format } from 'date-fns'
import { Check, ChevronLeft, CircleAlert, CircleCheckBig, CircleX, Download, FileText, Image, Printer, RefreshCw, SlidersHorizontal, TriangleAlert, Upload } from 'lucide-react'
import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useRoles } from '@/features/auth/authStore'
import { attempt } from '@/features/money/form'
import { downloadFiles, usePrepressWrites } from '@/features/prepress/api'
import { checkedToast } from '@/features/prepress/checkedToast'
import { ApproveDialog, ParamsDialog, ReplaceDialog } from '@/features/prepress/dialogs'
import { canPrepress, percent } from '@/features/prepress/model'
import { SheetPicture } from '@/features/prepress/parts'
import { formatDateTime, formatInt, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useImposition, usePreflight } from './api'

function ReportHead({ order, children }: { order: string; children?: React.ReactNode }) {
  const navigate = useNavigate()
  const fromOrder = Boolean((useLocation().state as { fromOrder?: boolean } | null)?.fromOrder)
  return (
    <div className="flex min-h-9 flex-none items-center gap-2">
      <Button variant="ghost" onClick={() => navigate(fromOrder ? `/orders/${order}` : `/orders/${order}/history`)}>
        <ChevronLeft />
        {fromOrder ? 'Замовлення' : 'Хронологія'} {order}
      </Button>
      <div className="ml-auto flex gap-2">
        {children}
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
    <section className="grid flex-none gap-6 rounded-lg border bg-card px-5 py-4 phone:grid-cols-2! phone:gap-3 phone:px-3" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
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
  const roles = useRoles()
  const { check } = usePrepressWrites()
  const [action, setAction] = useState<'approve' | 'replace' | null>(null)
  const [busy, setBusy] = useState(false)
  if (q.isError) return <Missing text="Звіт префлайту не знайдено" />
  const r = q.data
  const failed = r?.checks.filter((c) => c.status === 'error') ?? []
  const warned = r?.checks.filter((c) => c.status === 'warn').length ?? 0
  // the windows of the journal work with its row
  const row = r && { id: r.id, order: r.order, client: r.client, item: r.item, qty: r.qty, unit: r.unit, file: r.file, profile: r.profile, checkedAt: r.started_at, state: r.result, issues: [...failed, ...r.checks.filter((c) => c.status === 'warn')], approved: r.approved, open: r.open }
  const again = async () => {
    setBusy(true)
    await attempt('Макет не перевірено')(check(r!.id), checkedToast)
    setBusy(false)
  }
  return (
    <>
      <ReportHead order={r?.order ?? id.replace(/-\d+$/, '')}>
        {canPrepress(roles) && r?.open && (
          <>
            <Button variant="outline" onClick={() => setAction('replace')}>
              <Upload />
              Замінити макет
            </Button>
            {r.result === 'error' && (
              <Button variant="outline" onClick={() => setAction('approve')}>
                <CircleCheckBig />
                Погодити попри помилку
              </Button>
            )}
            <Button variant="outline" disabled={busy} onClick={() => void again()}>
              <RefreshCw className={busy ? 'animate-spin' : undefined} />
              Перевірити ще раз
            </Button>
          </>
        )}
      </ReportHead>
      {action === 'approve' && row && <ApproveDialog r={row} onClose={() => setAction(null)} />}
      {action === 'replace' && row && <ReplaceDialog r={row} onClose={() => setAction(null)} />}
      {r ? (
        <Summary
          cells={[
            ['Файл', <span key="file" className="mono font-normal">{r.file}</span>],
            [
              'Результат',
              r.result === 'error' ? (
                <span key="error" className="flex items-center gap-1 text-destructive">
                  <CircleX className="size-4" />
                  {failed.length} {plural(failed.length, ['помилка', 'помилки', 'помилок'])}
                </span>
              ) : r.result === 'warn' ? (
                <span key="warn" className="flex items-center gap-1 text-warning">
                  <TriangleAlert className="size-4" />
                  {warned} {plural(warned, ['попередження', 'попередження', 'попереджень'])}
                </span>
              ) : (
                <span key="ok" className="flex items-center gap-1 text-success" title={r.approved ? `${r.approved.by} · ${formatDateTime(r.approved.at)}` : undefined}>
                  <Check className="size-4 flex-none" />
                  {r.approved ? `Погоджено · ${r.approved.reason}` : 'Без помилок'}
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
      <section className="grid min-h-0 flex-1 grid-cols-[316px_minmax(0,1fr)] phone:grid-cols-1 phone:flex-none overflow-hidden rounded-lg border bg-card">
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
  const roles = useRoles()
  const r = q.data
  const { run } = usePrepressWrites()
  const [params, setParams] = useState(false)
  const [busy, setBusy] = useState(false)
  const again = async () => {
    setBusy(true)
    await attempt('Розкладку не перераховано')(run(r!.id), () => toast.success('Розкладку перераховано'))
    setBusy(false)
  }
  if (q.isError) return <Missing text="Спуск для цього виробу ще не створено" />
  return (
    <>
      <ReportHead order={r?.order ?? id.replace(/-\d+$/, '')}>
        {canPrepress(roles) && r && (
          <>
            {r.open && (
              <Button variant="outline" onClick={() => setParams(true)}>
                <SlidersHorizontal />
                Параметри
              </Button>
            )}
            <Button variant="outline" onClick={() => void downloadFiles(r.files)}>
              <Download />
              Завантажити файли
            </Button>
            {r.open && (
              <Button variant="outline" disabled={busy} onClick={() => void again()}>
                <RefreshCw className={busy ? 'animate-spin' : undefined} />
                Перерахувати
              </Button>
            )}
          </>
        )}
      </ReportHead>
      {params && r && <ParamsDialog id={r.id} onClose={() => setParams(false)} />}
      {r ? (
        <Summary
          cells={[
            ['Виріб', `${r.item.split(',')[0]} ${r.item_size.w} × ${r.item_size.h} мм`],
            ['Спуск', `${r.per_sheet} шт / аркуш ${r.sheet.name}`],
            ['Аркушів', `${r.sheets - r.overs} + ${r.overs}`],
            ['Заповнення', percent(r.utilization)],
            ['Виконано', r.done ? `${formatDateTime(r.done.at)} · ${r.done.by}` : 'автоматично після «В роботу»'],
          ]}
        />
      ) : (
        <Skeleton className="h-[76px] w-full" />
      )}
      <section className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] phone:grid-cols-1 phone:flex-none overflow-hidden rounded-lg border bg-card">
        <div className="grid place-items-center overflow-auto bg-muted/60 p-4">
          {r && <SheetPicture p={r} maxW={400} maxH={560} />}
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
                ['Вильоти', `${r.bleed} мм з кожного боку → ${r.item_size.w + 2 * r.bleed} × ${r.item_size.h + 2 * r.bleed} мм`],
                ['Відступ між виробами', `${r.gap} мм`],
                ['Спуск', `${r.layout.cols} × ${r.layout.rows} = ${r.per_sheet} шт на аркуш, ${r.layout.rotated ? 'з поворотом' : 'без повороту'}`],
                ['Друк', r.duplex ? '4+4, звороток через бік' : '4+0'],
                ['Аркушів', `${r.sheets - r.overs} + ${r.overs} запас = ${r.sheets}`],
                ['Заповнення аркуша', percent(r.utilization)],
                ['Машина', r.machine],
              ] as Array<[string, string]>
            ).map(([l, v]) => (
              <div key={l} className="flex items-start justify-between gap-4 border-b py-2.5 text-[13px]">
                <span className="text-muted-foreground">{l}</span>
                <span className="num text-right">{v}</span>
              </div>
            ))}
          {r && (
            <>
              <span className="mt-4 mb-1 text-base font-semibold">Файли</span>
              {r.files.map((f) => (
                <div key={f.label} className="flex items-center gap-2.5 border-b py-2 text-[13px]">
                  <FileText className="size-4 flex-none text-muted-foreground" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span>{f.label}</span>
                    <span className="mono truncate text-xs text-muted-foreground" title={f.name}>
                      {f.name}
                    </span>
                  </span>
                  <Button variant="ghost" size="icon-sm" aria-label={`Завантажити: ${f.label}`} onClick={() => void downloadFiles([f])}>
                    <Download />
                  </Button>
                </div>
              ))}
              <Log lines={r.log} />
            </>
          )}
        </div>
      </section>
    </>
  )
}
