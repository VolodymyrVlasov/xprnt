import { Camera, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ExternalLink, FileText, ScanText, Upload, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Button } from '@/components/ui/button'
import { useBranchScope } from '@/features/branches/scope'
import { attempt } from '@/features/money/form'
import { nNum } from '@/features/nomenclature/format'
import { fileSize, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useStockWrites } from './api'
import { sum } from './model'
import { BranchField } from './parts'
import type { ScanFile } from './types'

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif'
const MAX = 20_000_000
/** examples of the prototype (mocks/data/stockScan.ts): until a model is connected only they are read */
const SAMPLES = import.meta.env.VITE_USE_MOCKS === 'false' ? [] : [
  { id: 'waybill', label: 'Накладна PDF', file: 'nakladna-8907.pdf' },
  { id: 'invoice', label: 'Рахунок PDF', file: 'rakhunok-512.pdf' },
  { id: 'photo', label: 'Фото накладної', file: 'foto-2291.jpg' },
]

function fits(f: File): boolean {
  const ext = `.${f.name.split('.').pop()?.toLowerCase()}`
  const why = !ACCEPT.split(',').includes(ext) ? 'Потрібен PDF або фото' : f.size > MAX ? 'Файл більший за 20 МБ' : null
  if (why) toast.error(f.name, { description: why })
  return !why
}

function FileRow({ name, meta, onRemove }: { name: string; meta: string; onRemove: () => void }) {
  return (
    <div className="flex min-h-11 items-center gap-3 border-t text-sm">
      <FileText className="size-[18px] flex-none text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
      <span className="num text-xs text-muted-foreground">{meta}</span>
      <Button variant="ghost" size="icon-sm" aria-label={`Прибрати ${name}`} title="Прибрати файл" onClick={onRemove}>
        <X />
      </Button>
    </div>
  )
}

/** «Розпізнати документ» (Stock-Scan): pages of one waybill or invoice → a draft of a receipt */
export function ScanDialog({ onClose }: { onClose: () => void }) {
  const scope = useBranchScope()
  const navigate = useNavigate()
  const { scanReceipt } = useStockWrites()
  const [branchId, setBranchId] = useState(scope.branchId)
  const [files, setFiles] = useState<File[]>([])
  const [sample, setSample] = useState<string | null>(null)
  const [over, setOver] = useState(false)
  const pick = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const add = (list: FileList | null) => {
    const good = [...(list ?? [])].filter(fits)
    if (good.length) setFiles((f) => [...f, ...good])
  }
  const chosen = SAMPLES.find((s) => s.id === sample)
  const input = (ref: React.RefObject<HTMLInputElement | null>, label: string, props: React.ComponentProps<'input'>) => (
    <input
      ref={ref}
      type="file"
      hidden
      aria-label={label}
      onChange={(e) => {
        add(e.target.files)
        e.target.value = ''
      }}
      {...props}
    />
  )
  return (
    <FormDialog
      title="Розпізнати документ"
      onClose={onClose}
      action={{
        label: 'Розпізнати',
        icon: <ScanText />,
        disabled: !branchId || (!files.length && !sample),
        run: () =>
          attempt('Не вдалося розпізнати')(scanReceipt(files, branchId, sample), (r) => {
            onClose()
            void navigate(`/stock/receipts/${encodeURIComponent(r.id)}`)
          }),
      }}
    >
      <div className="flex flex-col gap-4">
        {scope.showBranch && <BranchField value={branchId} onChange={setBranchId} />}
        <div
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            add(e.dataTransfer.files)
          }}
          className={cn('flex flex-col items-center gap-2.5 rounded-lg border-[1.5px] border-dashed border-input px-4 py-7 text-center text-sm', over && 'border-primary bg-primary/6')}
        >
          <Upload className="size-6 text-muted-foreground" />
          <b className="font-semibold">Перетягніть накладну або рахунок</b>
          <span className="text-xs text-muted-foreground">PDF або фото, усі сторінки одного документа</span>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" onClick={() => pick.current?.click()}>
              Вибрати файли
            </Button>
            <Button variant="outline" onClick={() => camera.current?.click()}>
              <Camera />
              Зняти фото
            </Button>
          </div>
          {input(pick, 'Файли документа', { multiple: true, accept: ACCEPT })}
          {input(camera, 'Фото документа', { accept: 'image/*', capture: 'environment' })}
        </div>
        {(chosen || files.length > 0) && (
          <div>
            {chosen && <FileRow name={chosen.file} meta="приклад" onRemove={() => setSample(null)} />}
            {files.map((f, i) => (
              <FileRow key={i} name={f.name} meta={fileSize(f.size)} onRemove={() => setFiles(files.filter((x) => x !== f))} />
            ))}
          </div>
        )}
        {SAMPLES.length > 0 && !chosen && !files.length && (
          <div className="flex flex-wrap items-center gap-1 text-[13px]">
            <span className="mr-1 text-muted-foreground">Приклади:</span>
            {SAMPLES.map((s) => (
              <Button key={s.id} variant="ghost" size="sm" onClick={() => setSample(s.id)}>
                {s.label}
              </Button>
            ))}
          </div>
        )}
      </div>
    </FormDialog>
  )
}

const cell = 'border border-neutral-400 px-2.5 py-1'
/** an example document: looks like a page of the supplier in any theme */
function Paper({ paper, active, tilt }: { paper: NonNullable<ScanFile['paper']>; active: string | null; tilt: boolean }) {
  const vat = paper.withVat ? 'з ПДВ' : 'без ПДВ'
  return (
    <div className={cn('mx-auto w-[720px] bg-white px-7 pt-4 pb-5 text-xs leading-4 text-neutral-900 shadow-md', tilt && '-rotate-1')}>
      <div className="text-[15px] leading-5 font-bold">{paper.title}</div>
      <div className="mt-1 mb-2.5">Постачальник: {paper.supplierName}</div>
      <table className="num w-full border-collapse">
        <thead>
          <tr className="bg-neutral-100">
            {['№', 'Товар', 'Од.', 'К-сть', `Ціна ${vat}`, `Сума ${vat}`].map((h) => (
              <th key={h} className={cn(cell, 'font-semibold')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {paper.lines.map((l, i) => (
            <tr key={l.id} data-active={l.id === active || undefined} className="data-active:bg-amber-200">
              <td className={cn(cell, 'text-center')}>{i + 1}</td>
              <td className={cell}>{l.text}</td>
              <td className={cell}>{l.unit}</td>
              <td className={cn(cell, 'text-right')}>{nNum(l.qty, 2)}</td>
              <td className={cn(cell, 'text-right whitespace-nowrap')}>{sum(l.price ?? 0)}</td>
              <td className={cn(cell, 'text-right whitespace-nowrap')}>{sum(l.sum ?? 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="num mt-2 text-right">
        {!paper.withVat && `Разом без ПДВ: ${formatMoney(paper.net ?? 0)}   ПДВ ${paper.vatRate} %: ${formatMoney(paper.vat ?? 0)}   `}
        <b>Разом з ПДВ: {formatMoney(paper.total ?? 0)}</b>
      </div>
    </div>
  )
}

const ZOOMS = [1, 1.5, 2]
/** the document under the table: the row chosen in the table is marked on it */
export function DocViewer({ files, active }: { files: ScanFile[]; active: string | null }) {
  const [open, setOpen] = useState(true)
  const [index, setIndex] = useState(0)
  const [zoom, setZoom] = useState(0)
  const [broken, setBroken] = useState<string | null>(null)
  const area = useRef<HTMLDivElement>(null)
  useEffect(() => {
    area.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' })
  }, [active])
  const file = files[Math.min(index, files.length - 1)]
  const pdf = file.type === 'application/pdf'
  const icon = (label: string, i: React.ReactNode, onClick: () => void, disabled = false) => (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {i}
    </Button>
  )
  return (
    <section aria-label="Документ" className={cn('flex flex-none flex-col overflow-hidden rounded-lg border bg-card', open && 'h-[292px]')}>
      <div className={cn('flex h-10 flex-none items-center gap-1 bg-muted pr-2 pl-4', open && 'border-b')}>
        <FileText className="mr-1.5 size-4 flex-none text-muted-foreground" />
        <h2 className="m-0 min-w-0 truncate text-sm font-semibold">{file.name}</h2>
        {files.length > 1 && (
          <span className="num flex items-center text-xs text-muted-foreground">
            {icon('Попередній файл', <ChevronLeft />, () => setIndex(index - 1), index === 0)}
            {index + 1} з {files.length}
            {icon('Наступний файл', <ChevronRight />, () => setIndex(index + 1), index === files.length - 1)}
          </span>
        )}
        <span className="ml-auto flex items-center">
          {open && !(pdf && file.url) && (
            <>
              {icon('Зменшити', <ZoomOut />, () => setZoom(zoom - 1), zoom === 0)}
              {icon('Збільшити', <ZoomIn />, () => setZoom(zoom + 1), zoom === ZOOMS.length - 1)}
            </>
          )}
          {file.url && icon('Відкрити файл', <ExternalLink />, () => window.open(file.url!, '_blank', 'noopener'))}
          {icon(open ? 'Згорнути документ' : 'Розгорнути документ', open ? <ChevronDown /> : <ChevronUp />, () => setOpen(!open))}
        </span>
      </div>
      {open && (
        <div ref={area} className="min-h-0 flex-1 overflow-auto bg-muted/60 p-4">
          {file.paper ? (
            <div style={{ zoom: ZOOMS[zoom] }}>
              <Paper paper={file.paper} active={active} tilt={!pdf} />
            </div>
          ) : pdf ? (
            <iframe title={file.name} src={file.url!} className="size-full border-0 bg-white" />
          ) : broken === file.id ? (
            <p className="m-0 grid h-full place-items-center text-sm text-muted-foreground">Браузер не показує цей формат. Відкрийте файл окремо.</p>
          ) : (
            <img src={file.url!} alt={file.name} className="mx-auto block max-w-none" style={{ width: `${ZOOMS[zoom] * 100}%` }} onError={() => setBroken(file.id)} />
          )}
        </div>
      )}
    </section>
  )
}
