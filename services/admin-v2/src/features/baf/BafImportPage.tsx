import { ArrowRight, Check, CircleAlert, Download, Eye, LoaderCircle, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { Segmented } from '@/components/shared/Segmented'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { MenuField } from '@/features/constructor/view/controls'
import { guessMapping, type Mapping, rememberMapping, savedMapping } from '@/features/import/columns'
import { ColumnsStep } from '@/features/import/ColumnsStep'
import { dataOf, headersOf, type SheetFile, withCsv, withSheet } from '@/features/import/file'
import { type BadFile, download, FilesCard, isBad } from '@/features/import/FilesCard'
import { ImportSteps } from '@/features/import/ImportSteps'
import { ApiError } from '@/lib/api'
import { useQueryClient } from '@tanstack/react-query'
import { formatInt } from '@/lib/format'

import { bafKeys, useBafIndex, useOpenBafOrders } from './api'
import { ClientsCheck, ItemsCheck, OrdersCheck } from './checks'
import { ImportsCard } from './ImportsCard'
import { FIELDS, guessKind, KIND_LABEL, lacking } from './fields'
import { dismissBafJob, resumeBafJob, type Sent, startBafJob, useBafJob } from './job'
import { JobCard } from './JobCard'
import { bodyOf, checkAll, type Drafts, draftsOf, type Picks, SAMPLES, skippedRows, type Whom, withNewGroup } from './model'
import { OpenOrders } from './OpenOrders'
import { PreviewDialog } from './PreviewDialog'
import type { BafIndex, BafKind, ImportBody, ImportCount, ImportResult } from './types'

const BACK = '/system/modules/baf'

interface BafFile extends SheetFile {
  kind: BafKind
  mapping: Mapping
}
const section = (kind: BafKind) => `baf-${kind}`
const mapped = (f: SheetFile, kind: BafKind): BafFile => {
  const headers = headersOf(f)
  return { ...f, kind, mapping: savedMapping(section(kind), headers, FIELDS[kind]) ?? guessMapping(headers, FIELDS[kind]) }
}
const recognise = (f: SheetFile) => mapped(f, guessKind(headersOf(f)))

type Tab = keyof Drafts
const TAB_LABEL: Record<Tab, string> = { clients: 'Клієнти', items: 'Номенклатура', orders: 'Замовлення' }
const TABS: Tab[] = ['clients', 'items', 'orders']
const NONE: Drafts = { clients: [], items: [], orders: [] }
const WHOM: Record<Whom, string> = { buyers: 'Покупців', suppliers: 'Постачальників', all: 'Покупців і постачальників' }

interface Report {
  rows: ({ name: string; skipped: number; to?: string } & ImportCount)[]
  /** left out, with the reason */
  skipped: string[][]
}
/** `sent` is unknown after a reload of the page: then the report has only what the server says */
function reportOf(r: ImportResult, sent: Sent | null): Report {
  const has = (list: Tab, c: ImportCount) => (sent ? sent.body[list].length + sent.off[list] > 0 : c.created + c.updated + c.same + c.skipped > 0)
  const row = (name: string, c: ImportCount, left: number, to?: string) => ({ name, ...c, skipped: c.skipped + left, to })
  return {
    rows: [
      ...(has('clients', r.clients) ? [row('Клієнти', r.clients, sent?.off.clients ?? 0, '/clients')] : []),
      ...(r.suppliers.created + r.suppliers.updated ? [row('Постачальники', r.suppliers, 0)] : []),
      ...(has('items', r.items) ? [row('Номенклатура', r.items, sent?.off.items ?? 0, '/catalog/nomenclature')] : []),
      ...(has('orders', r.orders) ? [row('Замовлення', r.orders, sent?.off.orders ?? 0)] : []),
    ],
    skipped: [...(sent?.skipped ?? []), ...r.notes.filter((n) => n.kind === 'skipped').map((n) => [TAB_LABEL[n.list as Tab] ?? 'Постачальники', n.code, n.title, n.text])],
  }
}

/** /system/settings/import-baf: Baf-Import-1…4, Baf-Check-* */
export function BafImportPage() {
  const role = useCurrentUser().role.role
  return role === 'admin' ? <Loader /> : <ForbiddenPage />
}
function Loader() {
  const ix = useBafIndex()
  if (ix.isError)
    return (
      <section className="rounded-lg border bg-card">
        <StateBlock className="min-h-[420px]" tone="error" icon={<CircleAlert />} title="Не вдалося завантажити дані для імпорту">
          <Button variant="outline" onClick={() => void ix.refetch()}>
            Спробувати ще раз
          </Button>
        </StateBlock>
      </section>
    )
  if (!ix.data) return <Skeleton className="h-[420px]" />
  return <Wizard ix={ix.data} />
}

function Wizard({ ix }: { ix: BafIndex }) {
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [files, setFiles] = useState<(BafFile | BadFile)[]>([])
  const [fileId, setFileId] = useState<string | null>(null)
  const [whom, setWhom] = useState<Whom>('buyers')
  const [drafts, setDrafts] = useState<Drafts>(NONE)
  const [picks, setPicks] = useState<Picks>(new Map())
  const [tab, setTab] = useState<Tab>('clients')
  const openOrders = useOpenBafOrders().data ?? []
  const { job, sent } = useBafJob()
  const [starting, setStarting] = useState(false)
  const leaving = useRef(false)
  const qc = useQueryClient()
  useEffect(() => void resumeBafJob(), [])
  const importing = job?.write && job.state === 'running'
  const finished = job?.write && job.state === 'done' ? job : null
  const report = finished?.result ? reportOf(finished.result, sent) : null
  // what the wizard shows: its own step, or what the background work has come to
  const stage = report ? 4 : importing ? 3 : step

  const good = files.filter((f): f is BafFile => !isBad(f))
  const broken = files.length - good.length
  const file = good.find((f) => f.id === fileId) ?? good[0]
  const change = (id: string, f: (x: BafFile) => BafFile) => setFiles((all) => all.map((x) => (x.id === id && !isBad(x) ? f(x) : x)))
  const missing = good.flatMap((f) => lacking(f.kind, f.mapping).map((l) => `${f.name}: немає колонки «${l}»`))
  const lonely = good.some((f) => f.kind === 'lines') && !good.some((f) => f.kind === 'orders') ? 'Додайте файл замовлень: вироби належать до них' : undefined

  const checked = useMemo(() => checkAll(drafts, ix, picks), [drafts, ix, picks])
  // one key for one set of rows: a repeated request is written once
  const key = useMemo(() => (checked ? crypto.randomUUID() : ''), [checked])
  const chosen = TABS.reduce((n, t) => n + checked[t].filter((x) => x.on).length, 0)
  const tabs = TABS.filter((t) => drafts[t].length)

  const toCheck = () => {
    for (const f of good) rememberMapping(section(f.kind), headersOf(f), f.mapping)
    const next = draftsOf(good.map((f) => ({ kind: f.kind, rows: dataOf(f), mapping: f.mapping })), ix, whom)
    const first = TABS.find((t) => next[t].length)
    if (!first) return void toast.error('У файлах немає рядків для імпорту')
    setDrafts(next)
    setPicks(new Map())
    setTab(first)
    setStep(2)
  }
  const pick = (keys: string[], on: boolean) => setPicks((all) => new Map([...all, ...keys.map((k) => [k, on] as const)]))
  const edit =
    <T extends Tab>(kind: T) =>
    (keys: string[], f: (d: Drafts[T][number]) => Drafts[T][number]) => {
      const before = drafts[kind]
      const these = new Set(keys)
      setDrafts((all) => ({ ...all, [kind]: (all[kind] as Drafts[T][number][]).map((d) => (these.has(d.key) ? f(d) : d)) }))
      return () => setDrafts((all) => ({ ...all, [kind]: before }))
    }

  const failed = (title: string, e: unknown) => toast.error(title, { description: e instanceof ApiError ? e.detail : undefined })
  const run = async (write: boolean, what: Sent) => {
    setStarting(true)
    try {
      await startBafJob(write, what)
    } catch (e) {
      failed(write ? 'Не вдалося імпортувати' : 'Не вдалося перевірити зміни', e)
    } finally {
      setStarting(false)
    }
  }
  const show = () => {
    const off = (t: Tab) => checked[t].filter((x) => !x.on).length
    const body: ImportBody = { ...bodyOf(checked), key, files: good.map((f) => f.name) }
    return run(false, { body, off: { clients: off('clients'), items: off('items'), orders: off('orders') }, skipped: skippedRows(checked) })
  }
  useEffect(() => {
    if (job?.state !== 'failed') return
    toast.error(job.write ? 'Не вдалося імпортувати' : 'Не вдалося перевірити зміни', { description: job.error })
    dismissBafJob()
  }, [job])
  const restart = () => {
    dismissBafJob()
    setFiles([])
    setDrafts(NONE)
    setStep(0)
  }
  const createdGroup = async (keys: string[], groupName: string, groupId: string) => {
    // the check needs to know the unit of the new group
    await qc.refetchQueries({ queryKey: bafKeys.index })
    setDrafts((all) => ({ ...all, items: withNewGroup(all.items, keys, groupName, groupId) }))
  }

  const busy = starting || job?.state === 'running'
  const common = { checked, ix, picks, onPick: pick }
  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        {stage === 0 && (
          <Button disabled={!good.length || broken > 0} title={broken ? 'Приберіть файл, який не вдалося прочитати' : undefined} onClick={() => setStep(1)}>
            <ArrowRight />
            Далі
          </Button>
        )}
        {stage === 1 && (
          <Button disabled={missing.length > 0 || Boolean(lonely)} title={missing[0] ?? lonely} onClick={toCheck}>
            <ArrowRight />
            Далі
          </Button>
        )}
        {stage === 2 && (
          <Button disabled={busy || !chosen} onClick={() => void show()}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Eye />}
            Переглянути зміни
          </Button>
        )}
        {stage === 4 && (
          <>
            <Button
              onClick={() => {
                dismissBafJob()
                navigate(BACK)
              }}
            >
              Готово
            </Button>
            <Button variant="outline" onClick={restart}>
              <Upload />
              Новий імпорт
            </Button>
            <Button variant="ghost" disabled={!report?.skipped.length} onClick={() => download('baf-propushcheni-riadky.csv', [['Дані', 'Код або номер', 'Назва', 'Причина'], ...report!.skipped])}>
              <Download />
              Пропущені рядки
            </Button>
          </>
        )}
        {(stage === 1 || stage === 2) && (
          <Button variant="outline" disabled={busy} onClick={() => setStep(step - 1)}>
            Назад
          </Button>
        )}
        {stage < 2 && (
          <Button variant="ghost" onClick={() => navigate(BACK)}>
            Скасувати
          </Button>
        )}
        {stage === 1 && good.length > 1 && file && <Segmented ariaLabel="Файл" value={file.id} onChange={setFileId} options={good.map((f) => ({ value: f.id, label: good.some((x) => x !== f && x.kind === f.kind) ? f.name : KIND_LABEL[f.kind] }))} />}
        {stage === 2 && tabs.length > 1 && <Segmented ariaLabel="Дані" value={tab} onChange={setTab} options={tabs.map((t) => ({ value: t, label: TAB_LABEL[t] }))} />}
        <ImportSteps step={stage} />
      </div>

      {job?.state === 'running' && <JobCard job={job} />}
      {stage === 0 && (
        <>
          <FilesCard<BafFile>
            files={files}
            kindOf={(f) => KIND_LABEL[f.kind]}
            samples={(Object.keys(SAMPLES) as BafKind[]).map((k) => ({ label: `Зразок: ${KIND_LABEL[k].toLowerCase()}`, onClick: () => download(SAMPLES[k].file, SAMPLES[k].rows) }))}
            onAdd={(added) => setFiles((all) => [...all, ...added.map((f) => (isBad(f) ? f : recognise(f)))])}
            onRemove={(id) => setFiles((all) => all.filter((f) => f.id !== id))}
          />
          {openOrders.length > 0 && <OpenOrders orders={openOrders} />}
          <ImportsCard />
        </>
      )}
      {stage === 1 && file && (
        <ColumnsStep file={file} fields={FIELDS[file.kind]} mapping={file.mapping} fieldTitle="Поле в системі" onMapping={(mapping) => change(file.id, (f) => ({ ...f, mapping }))} onCsv={(csv) => change(file.id, (f) => recognise(withCsv(f, csv)))} onSheet={(i) => change(file.id, (f) => recognise(withSheet(f, i)))} onHeader={(header) => change(file.id, (f) => recognise({ ...f, header }))}>
          <MenuField label="Дані" value={file.kind} groups={[{ items: (Object.keys(KIND_LABEL) as BafKind[]).map((value) => ({ value, label: KIND_LABEL[value] })) }]} onChange={(v) => v && change(file.id, (f) => mapped(f, v as BafKind))} />
          {file.kind === 'clients' && file.mapping.includes('role') && <MenuField label="Кого імпортувати" value={whom} groups={[{ items: (Object.keys(WHOM) as Whom[]).map((value) => ({ value, label: WHOM[value] })) }]} onChange={(v) => v && setWhom(v as Whom)} />}
        </ColumnsStep>
      )}
      {stage === 2 && (
        <div className="flex min-h-0 flex-1 flex-col gap-4">
          {tab === 'clients' && <ClientsCheck {...common} onChange={edit('clients')} />}
          {tab === 'items' && <ItemsCheck {...common} onChange={edit('items')} onNewGroup={createdGroup} />}
          {tab === 'orders' && <OrdersCheck {...common} onChange={edit('orders')} />}
        </div>
      )}
      {stage === 4 && report && (
        <>
          <ReportTable rows={report.rows} onOpen={navigate} />
          {openOrders.length > 0 && <OpenOrders orders={openOrders} />}
        </>
      )}

      {job && !job.write && job.state === 'done' && job.result && sent && <PreviewDialog result={job.result} action={{ label: 'Імпортувати', icon: <Check />, run: () => run(true, sent) }} onClose={dismissBafJob} />}

      <LeaveGuard dirty={files.length > 0 && stage < 3} passing={leaving} name="Імпорт з BAF" />
    </>
  )
}

function ReportTable({ rows, onOpen }: { rows: Report['rows']; onOpen: (path: string) => void }) {
  return (
    <section aria-label="Звіт" className="flex-none overflow-hidden rounded-lg border bg-card">
      <table className="tbl num w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className="[&>th]:h-10 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-right [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground [&>th:first-child]:text-left">
            <th>Дані</th>
            <th className="w-[140px]">Створено</th>
            <th className="w-[140px]">Оновлено</th>
            <th className="w-[140px]">Без змін</th>
            <th className="w-[140px]">Пропущено</th>
            <th className="w-[200px]" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="h-[52px] [&>td]:border-b [&>td]:px-3 [&>td]:text-right">
              <td className="!text-left font-semibold">{r.name}</td>
              <td>{formatInt(r.created)}</td>
              <td>{formatInt(r.updated)}</td>
              <td>{formatInt(r.same)}</td>
              <td>{formatInt(r.skipped)}</td>
              <td>
                {r.to && (
                  <Button variant="outline" size="sm" onClick={() => onOpen(r.to!)}>
                    Відкрити
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
