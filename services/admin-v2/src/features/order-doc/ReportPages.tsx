import { format } from 'date-fns'
import { Check, ChevronLeft, CircleAlert, CircleCheckBig, CircleX, Download, FileText, Printer, RefreshCw, SlidersHorizontal, TriangleAlert, Upload, Wrench } from 'lucide-react'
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
import { PagePreview } from '@/features/prepress/PagePreview'
import { SheetPicture } from '@/features/prepress/parts'
import { formatDateTime, formatInt, plural } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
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

/** «Звіт префлайту» (/preflight/:id): the pages of the layout on the left; summary, checks and log on the right. */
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
  const mayChange = Boolean(canPrepress(roles) && r?.open)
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
        {mayChange && (
          <>
            <Button variant="outline" onClick={() => setAction('replace')}>
              <Upload />
              Замінити макет
            </Button>
            {r!.result === 'error' && (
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
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)] gap-3 phone:flex-none phone:grid-cols-1">
          <PagePreview key={`${r.id} ${r.started_at}`} pages={r.pages} frame={r.frame} />
          <div className="flex min-h-0 flex-col gap-3 overflow-auto phone:overflow-visible">
            <Card title="Підсумок" className="flex-none">
              <dl className="m-0 px-4 pb-1 text-[13px]">
                <Line label="Профіль префлайту">{r.profile}</Line>
                <Line label={r.files.length > 1 ? 'Файли' : 'Назва файлу'}>
                  {r.files.map((f) =>
                    f.url ? (
                      <a key={f.url} href={f.url} target="_blank" rel="noreferrer" className="mono block break-all text-primary underline-offset-2 hover:underline">
                        {f.name}
                      </a>
                    ) : (
                      <button key={f.name} type="button" className="mono block cursor-pointer break-all text-right text-primary underline-offset-2 hover:underline" onClick={() => notImplemented('Це зразкові дані: файлу немає')}>
                        {f.name}
                      </button>
                    ),
                  )}
                </Line>
                <Line label="Результат">
                  {r.result === 'error' ? (
                    <span className="flex items-center gap-1 text-destructive">
                      <CircleX className="size-4" />
                      {failed.length} {plural(failed.length, ['помилка', 'помилки', 'помилок'])}
                    </span>
                  ) : r.result === 'warn' ? (
                    <span className="flex items-center gap-1 text-warning">
                      <TriangleAlert className="size-4" />
                      {warned} {plural(warned, ['попередження', 'попередження', 'попереджень'])}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-success" title={r.approved ? `${r.approved.by} · ${formatDateTime(r.approved.at)}` : undefined}>
                      <Check className="size-4 flex-none" />
                      {r.approved ? `Погоджено · ${r.approved.reason}` : 'Без помилок'}
                    </span>
                  )}
                </Line>
                <Line label="Запуск">{r.started_by}</Line>
                <Line label="Виконано">
                  {format(new Date(r.started_at), 'dd.MM.yyyy HH:mm')} · {(r.duration_ms / 1000).toFixed(1).replace('.', ',')} с
                </Line>
              </dl>
            </Card>
            <Card title="Перевірка" className="min-h-48 flex-1 phone:min-h-0">
              <ul className="m-0 min-h-0 flex-1 list-none overflow-auto p-0 phone:overflow-visible">
                {r.checks.map((c) => (
                  <li key={c.name} className="flex items-center gap-2.5 border-t px-4 py-2 text-[13px]">
                    {c.status === 'ok' ? <Check className="size-4 flex-none text-success" aria-label="Гаразд" /> : c.status === 'warn' ? <TriangleAlert className="size-4 flex-none text-warning" aria-label="Попередження" /> : <CircleX className="size-4 flex-none text-destructive" aria-label="Помилка" />}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-medium">{c.name}</span>
                      <span className="num text-xs text-muted-foreground">
                        <span className={cn(c.status === 'error' && 'text-destructive', c.status === 'warn' && 'text-warning')}>{c.actual}</span> · очікується {c.expected}
                      </span>
                    </span>
                    {c.status === 'error' && mayChange && (
                      <Button variant="outline" size="sm" onClick={() => notImplemented('Автоматичне виправлення ще не готове')}>
                        <Wrench />
                        Виправити
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Лог виконання" className="flex-none">
              <pre className="mono m-0 h-24 overflow-auto border-t bg-muted px-4 py-2.5 text-xs leading-5 whitespace-pre-wrap">{r.log.join('\n')}</pre>
            </Card>
          </div>
        </div>
      ) : (
        <Skeleton className="min-h-96 w-full flex-1" />
      )}
    </>
  )
}

function Card({ title, className, children }: { title: string; className?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={cn('flex flex-col overflow-hidden rounded-lg border bg-card', className)}>
      <h2 className="m-0 flex-none px-4 py-2.5 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t py-1.5">
      <dt className="flex-none text-muted-foreground">{label}</dt>
      <dd className="num m-0 flex min-w-0 flex-col items-end text-right font-medium">{children}</dd>
    </div>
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
