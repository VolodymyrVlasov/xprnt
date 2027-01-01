import { Check, ChevronLeft, CircleAlert, FileSpreadsheet, FileText, LoaderCircle, Lock, Trash2, Upload } from 'lucide-react'
import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { cutTypeOf, requirementLines, sizeText } from '@/features/constructor/model/requirements'
import type { SourceIndex } from '@/features/constructor/model/sources'
import type { CalcValues, Product } from '@/features/constructor/types'
import { designPlaces } from '@/features/constructor/model/places'
import { Requirements } from '@/features/constructor/view/CalcView'
import { ApiError } from '@/lib/api'
import { REAL_ORDERS } from '@/lib/env'
import { formatInt, plural } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'

import { runPreflight, uploadOrderFile } from './api'
import { expectedFiles, needsVdp } from './orderItem'
import type { LayoutFile, PreflightResult, VdpFile } from './types'

/** the server only stores the layout: the preflight comes with its module, till then the manager looks at the file */
const STORED: PreflightResult = { ok: true, dpi: 0, colorModel: '', contour: null, pages: 0, sizeMb: 0, dims: '', warnings: [] }

const SideLayouts = lazy(() => import('@/features/designer/SideLayouts'))

/** ③ «Макети» (Calc-Layout, Calc-Locked): files with a fast preflight, the data file, the same requirements as on step ② */
export function StepLayouts({
  product,
  ix,
  values,
  quantity,
  files,
  setFiles,
  vdpFile,
  setVdpFile,
  locked,
  viewNote,
  onReplaceLayout,
  onDowngrade,
  onDesign,
  onPlace,
}: {
  product: Product
  ix: SourceIndex
  values: CalcValues
  quantity: number
  files: LayoutFile[]
  setFiles: (f: LayoutFile[] | ((prev: LayoutFile[]) => LayoutFile[])) => void
  vdpFile: VdpFile | null
  setVdpFile: (f: VdpFile | null) => void
  locked?: boolean
  /** not in production, yet only to look at */
  viewNote?: string
  /** order in work that is not printing yet */
  onReplaceLayout?: () => void
  onDowngrade?: () => void
  /** goods and canvases: the files belong to the design, a new file changes the size of the print */
  onDesign: (p: Pick<CalcValues, 'places' | 'design'>) => void
  /** opens the editor */
  onPlace: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const vdpInput = useRef<HTMLInputElement>(null)
  const replaceInput = useRef<HTMLInputElement>(null)
  /** the file that «Замінити» has been pressed on */
  const replaced = useRef<LayoutFile | null>(null)
  const [over, setOver] = useState(false)
  const lines = useMemo(() => requirementLines(product, values, ix), [product, values, ix])
  const expected = expectedFiles(product, values, ix)
  const formats = product.tech.formats
  const accept = formats.map((f) => `.${f}${f === 'jpg' ? ',.jpeg' : ''}`).join(',')
  const bleedSize = values.size ? sizeText(values.size, 2 * product.tech.bleedMm) : '—'
  const cut = cutTypeOf(product, values, ix)
  const book = product.templateKey === 'booklet'

  /** `old` — the file whose place the new one takes */
  const add = (list: FileList | null, old: LayoutFile | null = null) => {
    if (!list?.length) return
    const picked = Array.from(list).slice(0, old ? 1 : Math.max(1, expected - files.length))
    const fresh = picked.map((f) => ({ name: f.name, size: f.size, preflight: null as PreflightResult | null }))
    setFiles((prev) => (old ? prev.map((x) => (x === old ? fresh[0] : x)) : [...prev, ...fresh].slice(-Math.max(expected, 1))))
    if (REAL_ORDERS) {
      picked.forEach((f, i) => {
        void uploadOrderFile(f)
          .then((r) => setFiles((prev) => prev.map((x) => (x === fresh[i] ? { ...r, preflight: STORED } : x))))
          .catch((e: unknown) => {
            // a replacement that has failed leaves the old file
            setFiles((prev) => prev.flatMap((x) => (x !== fresh[i] ? [x] : old ? [old] : [])))
            toast.error(`Не вдалося завантажити «${f.name}»`, { description: e instanceof ApiError ? e.detail : undefined })
          })
      })
      return
    }
    // fake upload → preflight right away
    for (const f of fresh)
      void runPreflight(product.id, { fileName: f.name, sizeBytes: f.size, bleedSize, cut: cut !== '' })
        .then((r) => setFiles((prev) => prev.map((x) => (x.name === f.name && !x.preflight ? { ...x, preflight: r } : x))))
        .catch(() => toast.error(`Префлайт «${f.name}» не виконано`))
  }
  const full = files.length >= Math.max(expected, 1)

  return (
    <div className="grid grid-cols-[minmax(0,690fr)_minmax(0,372fr)] phone:grid-cols-1 gap-6">
      <div className="flex flex-col gap-2.5">
        {locked && (
          <div className="flex items-start gap-3 rounded-md bg-warning-soft px-4 py-3 text-[13px] text-warning">
            <Lock className="mt-0.5 size-4 flex-none" />
            <span className="flex-1">
              {viewNote
                ? viewNote
                : onReplaceLayout
                  ? 'Замовлення в роботі: макет можна замінити, доки воно не друкується.'
                  : 'Замовлення в роботі — заміна файлів недоступна. Заміна макета можлива після пониження стану замовлення.'}
            </span>
            {onReplaceLayout && (
              <Button variant="outline" size="sm" className="bg-background text-foreground" onClick={onReplaceLayout}>
                <Upload />
                Замінити макет
              </Button>
            )}
            {onDowngrade && !viewNote && (
              <Button variant="outline" size="sm" className="bg-background text-foreground" onClick={onDowngrade}>
                <ChevronLeft />
                Понизити стан…
              </Button>
            )}
          </div>
        )}
        {!files.length && designPlaces(product, values, ix) ? (
          <Suspense fallback={null}>
            <SideLayouts product={product} ix={ix} values={values} locked={locked} onChange={onDesign} onPlace={onPlace} />
          </Suspense>
        ) : (
          <>
            <span className="anno">
              Макет · {book ? `${expected} ${plural(expected, ['файл', 'файли', 'файлів'])}` : `${expected} ${plural(expected, ['комплект', 'комплекти', 'комплектів'])}`}
              {!book && expected > 1 && ` · очікуємо ${expected} ${plural(expected, ['файл', 'файли', 'файлів'])}`}
            </span>
            {!locked && !full && (
            <div
              role="button"
              tabIndex={0}
              onClick={() => input.current?.click()}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setOver(true)
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setOver(false)
                add(e.dataTransfer.files)
              }}
              className={cn('flex min-h-[84px] cursor-pointer items-center justify-center gap-3 rounded-md border-[1.5px] border-dashed border-input bg-background px-4 py-3', over && 'border-primary bg-primary/6')}
            >
              <Upload className="size-5 text-muted-foreground" />
              <span className="flex flex-col">
                <span>
                  <b>Перетягніть макет</b> або <span className="text-primary">виберіть файл</span>
                </span>
                <span className="text-xs text-muted-foreground">{formats.map((f) => (f === 'pdf' ? 'PDF (одна чи кілька сторінок)' : f.toUpperCase())).join(' / ')} · до 200 МБ</span>
              </span>
              <input ref={input} type="file" hidden multiple={expected > 1} accept={accept || undefined} onChange={(e) => (add(e.target.files), (e.target.value = ''))} aria-label="Файл макета" />
            </div>
            )}
            <input ref={replaceInput} type="file" hidden accept={accept || undefined} onChange={(e) => (add(e.target.files, replaced.current), (e.target.value = ''))} aria-label="Новий файл макета" />
            {files.map((f) => (
              <div key={f.name} className="flex items-center gap-3 rounded-md border p-3">
                <Preview file={f} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <a {...(f.url ? { href: f.url, target: '_blank', rel: 'noreferrer' } : { href: '#', onClick: (e: React.MouseEvent) => e.preventDefault() })} className="truncate">
                    {f.name}
                  </a>
                  <span className="num text-xs text-muted-foreground">
                    {(f.size / 1_000_000).toLocaleString('uk-UA', { maximumFractionDigits: 1 }) || '0,1'} МБ{!REAL_ORDERS && ` · 1 сторінка · ${bleedSize}`}
                  </span>
                  {!f.preflight ? (
                    <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                      <LoaderCircle className="size-3.5 animate-spin" />
                      {REAL_ORDERS ? 'Завантажується…' : 'Префлайт виконується…'}
                    </span>
                  ) : REAL_ORDERS ? (
                    <span className="inline-flex items-center gap-1 text-[13px] font-medium text-success">
                      <Check className="size-3.5" />
                      Завантажено
                    </span>
                  ) : f.preflight.ok ? (
                    <span className="flex flex-wrap items-center gap-x-2 text-[13px]">
                      <span className="inline-flex items-center gap-1 font-medium text-success">
                        <Check className="size-3.5" />
                        Префлайт пройдено
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {f.preflight.dpi} dpi · {f.preflight.colorModel}
                        {f.preflight.contour ? ` · CutContour знайдено` : ''}
                      </span>
                      <button type="button" className="cursor-pointer border-none bg-transparent p-0 text-[13px] text-primary" onClick={() => notImplemented('Повний звіт префлайту')}>
                        Повний звіт ›
                      </button>
                    </span>
                  ) : (
                    <span className="flex flex-wrap items-center gap-x-2 text-[13px]">
                      <span className="inline-flex items-center gap-1 font-medium text-destructive">
                        <CircleAlert className="size-3.5" />
                        {f.preflight.warnings.join('; ')}
                      </span>
                      <button type="button" className="cursor-pointer border-none bg-transparent p-0 text-[13px] text-primary" onClick={() => notImplemented('Повний звіт префлайту')}>
                        Повний звіт ›
                      </button>
                    </span>
                  )}
                </div>
                {!locked && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Замінити файл"
                    title="Замінити файл"
                    disabled={!f.preflight}
                    onClick={() => {
                      replaced.current = f
                      replaceInput.current?.click()
                    }}
                  >
                    <Upload />
                  </Button>
                )}
                {!locked && (
                  <Button variant="ghost" size="icon-sm" aria-label="Видалити файл" onClick={() => setFiles((prev) => prev.filter((x) => x !== f))}>
                    <Trash2 />
                  </Button>
                )}
              </div>
            ))}
          </>
        )}
        {needsVdp(product, values) && (
          <>
            <span className="anno mt-1">Змінні дані</span>
            {vdpFile ? (
              <div className="flex items-center gap-3 rounded-md border p-3">
                <span className="grid size-7 flex-none place-items-center rounded-md bg-muted text-muted-foreground">
                  <FileSpreadsheet className="size-4" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <a href="#" onClick={(e) => e.preventDefault()} className="truncate">
                    {vdpFile.name}
                  </a>
                  <span className="num text-xs text-muted-foreground">Змінні дані · {formatInt(vdpFile.records)} записів · колонки: Імʼя, Номер</span>
                </div>
                {!locked && (
                  <Button variant="ghost" size="icon-sm" aria-label="Видалити файл" onClick={() => setVdpFile(null)}>
                    <Trash2 />
                  </Button>
                )}
              </div>
            ) : (
              <button type="button" onClick={() => vdpInput.current?.click()} className="flex cursor-pointer items-center gap-2 rounded-md border-[1.5px] border-dashed border-input bg-background px-4 py-2.5 text-left text-[13px]">
                <FileSpreadsheet className="size-4 text-muted-foreground" />
                Файл CSV / XLSX з іменами, номерами, кодами
              </button>
            )}
            <input
              ref={vdpInput}
              type="file"
              hidden
              accept=".csv,.xlsx"
              aria-label="Файл змінних даних"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) setVdpFile({ name: f.name, records: quantity })
                e.target.value = ''
              }}
            />
          </>
        )}
      </div>
      <Requirements lines={lines} />
    </div>
  )
}

/** the picture of an uploaded file; a click opens the file itself */
function Preview({ file }: { file: LayoutFile }) {
  const image = file.url && /\.(png|jpe?g|webp|gif)$/i.test(file.name)
  const body = image ? (
    <img src={file.url} alt={`Макет ${file.name}`} className="size-full object-contain" />
  ) : (
    <span className="flex flex-col items-center gap-0.5 text-[10px] font-medium uppercase">
      <FileText className="size-5" />
      {file.name.split('.').pop()}
    </span>
  )
  const cls = 'grid size-[72px] flex-none place-items-center overflow-hidden rounded-md border bg-muted text-muted-foreground no-underline'
  return file.url ? (
    <a href={file.url} target="_blank" rel="noreferrer" title={`Відкрити ${file.name}`} className={cls}>
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  )
}
