import { Check, ChevronLeft, CircleAlert, FileSpreadsheet, Image, LoaderCircle, Lock, Trash2, Upload } from 'lucide-react'
import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { cutTypeOf, requirementLines, sizeText } from '@/features/constructor/model/requirements'
import type { SourceIndex } from '@/features/constructor/model/sources'
import type { CalcValues, Product } from '@/features/constructor/types'
import { getParam } from '@/features/constructor/model/params'
import { shirtFill, shirtItem } from '@/features/constructor/model/goods'
import { Requirements } from '@/features/constructor/view/CalcView'
import { formatInt, plural } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'

import { runPreflight } from './api'
import { expectedFiles, needsVdp } from './orderItem'
import type { LayoutFile, PreflightResult, VdpFile } from './types'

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
  onDowngrade?: () => void
  /** T-shirts: the files belong to the design, a new file changes the size of the print */
  onDesign: (p: Pick<CalcValues, 'places' | 'design'>) => void
  /** opens the editor */
  onPlace: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const vdpInput = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const lines = useMemo(() => requirementLines(product, values, ix), [product, values, ix])
  const expected = expectedFiles(product, values)
  const formats = product.tech.formats
  const accept = formats.map((f) => `.${f}${f === 'jpg' ? ',.jpeg' : ''}`).join(',')
  const bleedSize = values.size ? sizeText(values.size, 2 * product.tech.bleedMm) : '—'
  const cut = cutTypeOf(product, values, ix)
  const book = product.templateKey === 'booklet'

  const add = (list: FileList | null) => {
    if (!list?.length) return
    const picked = Array.from(list).slice(0, Math.max(1, expected - files.length) || 1)
    const fresh = picked.map((f) => ({ name: f.name, size: f.size, preflight: null as PreflightResult | null }))
    setFiles((prev) => [...prev, ...fresh].slice(-Math.max(expected, 1)))
    // fake upload → preflight right away
    for (const f of fresh)
      void runPreflight(product.id, { fileName: f.name, sizeBytes: f.size, bleedSize, cut: cut !== '' })
        .then((r) => setFiles((prev) => prev.map((x) => (x.name === f.name && !x.preflight ? { ...x, preflight: r } : x))))
        .catch(() => toast.error(`Префлайт «${f.name}» не виконано`))
  }

  return (
    <div className="grid grid-cols-[minmax(0,690fr)_minmax(0,372fr)] gap-6">
      <div className="flex flex-col gap-2.5">
        {locked && (
          <div className="flex items-start gap-3 rounded-md bg-warning-soft px-4 py-3 text-[13px] text-warning">
            <Lock className="mt-0.5 size-4 flex-none" />
            <span className="flex-1">Замовлення в роботі — заміна файлів недоступна. Заміна макета можлива після пониження стану замовлення.</span>
            {onDowngrade && (
              <Button variant="outline" size="sm" className="bg-background text-foreground" onClick={onDowngrade}>
                <ChevronLeft />
                Понизити стан…
              </Button>
            )}
          </div>
        )}
        {values.shirt ? (
          <Suspense fallback={null}>
            <SideLayouts product={product} values={values} fill={shirtFill(ix, getParam(product, 'shirt'), values.shirt)} shirt={shirtItem(ix, getParam(product, 'shirt'), values.shirt)} locked={locked} onChange={onDesign} onPlace={onPlace} />
          </Suspense>
        ) : (
          <>
            <span className="anno">
              Макет · {book ? `${expected} ${plural(expected, ['файл', 'файли', 'файлів'])}` : `${expected} ${plural(expected, ['комплект', 'комплекти', 'комплектів'])}`}
              {!book && expected > 1 && ` · очікуємо ${expected} ${plural(expected, ['файл', 'файли', 'файлів'])}`}
            </span>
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
              aria-disabled={locked || undefined}
              className={cn('flex min-h-[84px] cursor-pointer items-center justify-center gap-3 rounded-md border-[1.5px] border-dashed border-input bg-background px-4 py-3', over && 'border-primary bg-primary/6', locked && 'pointer-events-none opacity-50')}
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
            {files.map((f) => (
              <div key={f.name} className="flex items-center gap-3 rounded-md border p-3">
                <div className="grid size-11 flex-none place-items-center rounded-md border bg-muted text-muted-foreground">
                  <Image className="size-4" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <a href="#" onClick={(e) => e.preventDefault()} className="truncate">
                    {f.name}
                  </a>
                  <span className="num text-xs text-muted-foreground">
                    {(f.size / 1_000_000).toLocaleString('uk-UA', { maximumFractionDigits: 1 }) || '0,1'} МБ · 1 сторінка · {bleedSize}
                  </span>
                  {!f.preflight ? (
                    <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                      <LoaderCircle className="size-3.5 animate-spin" />
                      Префлайт виконується…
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
