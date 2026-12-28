import { Check, CircleX, FileText, RotateCcw, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { NumInput } from '@/features/constructor/editor/panels/chrome'
import { COLOR_LABEL, FONTS_LABEL, FORMAT_LABEL } from '@/features/constructor/editor/rules'
import { Chips, ListSelect } from '@/features/constructor/editor/TechTab'
import type { Tech } from '@/features/constructor/types'
import { attempt } from '@/features/money/form'
import { fileSize, formatInt } from '@/lib/format'
import { cn } from '@/lib/utils'

import { usePreview, usePrepressWrites, useSetup } from './api'
import { checkedToast } from './checkedToast'
import { percent, REASON_MIN, TURN_LABEL } from './model'
import { ItemHead, SheetPicture } from './parts'
import type { ImpositionParams, ImpositionSetup, PreflightRow, Turn } from './types'

/** «Погодити попри помилку» (Pre-Approve) */
export function ApproveDialog({ r, onClose }: { r: PreflightRow; onClose: () => void }) {
  const { approve } = usePrepressWrites()
  const [reason, setReason] = useState('')
  return (
    <FormDialog
      title="Погодити попри помилку"
      width={520}
      onClose={onClose}
      action={{
        label: 'Погодити',
        icon: <Check />,
        disabled: reason.trim().length < REASON_MIN,
        run: () => attempt('Макет не погоджено')(approve(r.id, reason.trim()), () => (toast.success('Макет погоджено', { description: r.order }), onClose())),
      }}
    >
      <ItemHead r={r} sub={r.file} />
      <ul className="m-0 flex list-none flex-col p-0">
        {r.issues.filter((i) => i.status === 'error').map((i) => (
          <li key={i.name} className="flex gap-2.5 border-b py-2.5 first:pt-0 last:border-b-0 last:pb-0">
            <CircleX className="mt-0.5 size-4 flex-none text-destructive" />
            <span className="num flex min-w-0 flex-col text-sm">
              <span className="font-medium">
                {i.name}: {i.actual}
              </span>
              <span className="text-xs text-muted-foreground">потрібно {i.expected}</span>
            </span>
          </li>
        ))}
      </ul>
      <Field label="Причина">
        <textarea value={reason} aria-label="Причина" maxLength={300} onChange={(e) => setReason(e.target.value)} className="min-h-21 w-full resize-none rounded-md border border-input-soft bg-background px-3.5 pt-3.5 pb-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50" />
      </Field>
    </FormDialog>
  )
}

/** «Замінити макет» (Pre-Replace): the new file is checked at once */
export function ReplaceDialog({ r, onClose }: { r: Pick<PreflightRow, 'id' | 'order' | 'client' | 'item' | 'qty' | 'unit' | 'file'>; onClose: () => void }) {
  const { replace } = usePrepressWrites()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [over, setOver] = useState(false)
  return (
    <FormDialog title="Замінити макет" width={520} onClose={onClose} action={{ label: 'Замінити й перевірити', icon: <Check />, disabled: !file, run: () => attempt('Макет не замінено')(replace(r.id, file!), (row) => (checkedToast(row), onClose())) }}>
      <ItemHead r={r} sub={r.file} />
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0])
        }}
        className={cn('flex cursor-pointer flex-col items-center gap-2 rounded-lg border-[1.5px] border-dashed border-input bg-transparent px-6 py-7 text-sm font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', over && 'border-primary bg-primary/5')}
      >
        <Upload className="size-6 text-muted-foreground" />
        Перетягніть файл або виберіть
      </button>
      <input ref={input} type="file" hidden aria-label="Файл макета" accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff" onChange={(e) => (setFile(e.target.files?.[0] ?? null), (e.target.value = ''))} />
      {file && (
        <div className="flex items-center gap-2.5 rounded-md border px-3.5 py-1.5 text-[13px]">
          <FileText className="size-4 flex-none text-muted-foreground" />
          <span className="mono min-w-0 flex-1 truncate">{file.name}</span>
          <span className="num text-xs text-muted-foreground">{fileSize(file.size)}</span>
          <Button variant="ghost" size="icon-sm" aria-label="Прибрати файл" onClick={() => setFile(null)}>
            <X />
          </Button>
        </div>
      )}
    </FormDialog>
  )
}

/** «Базовий профіль» (Pre-Profile-Base) */
export function BaseProfileDialog({ tech, onClose }: { tech: Tech; onClose: () => void }) {
  const { saveBase } = usePrepressWrites()
  const [t, setT] = useState(tech)
  const set = (p: Partial<Tech>) => setT((x) => ({ ...x, ...p }))
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const same = JSON.stringify(t) === JSON.stringify(tech)
  return (
    <FormDialog title="Базовий профіль" width={640} onClose={onClose} action={{ label: 'Зберегти', icon: <Check />, disabled: same || !t.colorModels.length || !t.formats.length, run: () => attempt('Профіль не збережено')(saveBase(t), () => (toast.success('Базовий профіль збережено'), onClose())) }}>
      <div className="grid grid-cols-3 phone:grid-cols-1 gap-4">
        <NumInput label="Виліт" unit="мм" min={0} value={t.bleedMm} onChange={(bleedMm) => set({ bleedMm })} />
        <NumInput label="Безпечна зона" unit="мм" min={0} value={t.safeMm} onChange={(safeMm) => set({ safeMm })} />
        <NumInput label="Допуск розміру, ±" unit="мм" min={0} value={t.sizeToleranceMm} onChange={(sizeToleranceMm) => set({ sizeToleranceMm })} />
        <NumInput label="Мін. роздільність" unit="dpi" min={1} value={t.minDpi} onChange={(v) => set({ minDpi: Math.round(v) })} />
        <NumInput label="Сумарне покриття (TAC)" unit="%" min={1} value={t.tacMax} onChange={(v) => set({ tacMax: Math.round(v) })} />
        <ListSelect label="Шрифти" value={t.fonts} labels={FONTS_LABEL} onChange={(fonts) => set({ fonts })} />
      </div>
      <Chips label="Колірна модель" labels={COLOR_LABEL} value={t.colorModels} onToggle={(v) => set({ colorModels: toggle(t.colorModels, v) })} />
      <Chips label="Формати" labels={FORMAT_LABEL} value={t.formats} onToggle={(v) => set({ formats: toggle(t.formats, v) })} />
    </FormDialog>
  )
}

/** «Параметри розкладки» (Imp-Params) */
export function ParamsDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const setup = useSetup(id).data
  if (!setup)
    return (
      <FormDialog title="Параметри розкладки" width={820} onClose={onClose} action={{ label: 'Застосувати', icon: <Check />, disabled: true, run: async () => undefined }}>
        <Skeleton className="h-[440px] w-full" />
      </FormDialog>
    )
  return <ParamsForm setup={setup} onClose={onClose} />
}
const TURNS = (Object.keys(TURN_LABEL) as Turn[]).map((value) => ({ value, label: TURN_LABEL[value] }))
const same = (a: ImpositionParams, b: ImpositionParams) => a.sheetId === b.sheetId && a.gapMm === b.gapMm && a.turn === b.turn && a.overs === b.overs

function ParamsForm({ setup, onClose }: { setup: ImpositionSetup; onClose: () => void }) {
  const { setParams } = usePrepressWrites()
  const [p, setP] = useState(setup.params)
  const set = (x: Partial<ImpositionParams>) => setP((was) => ({ ...was, ...x }))
  const q = usePreview(setup.row.id, p)
  const layout = q.data?.layout
  // the picture of the previous parameters stays while the module answers
  const fresh = !q.isPlaceholderData && Boolean(layout)
  const lines: Array<[string, string]> = layout
    ? [
        ['На аркуші', `${layout.layout.cols} × ${layout.layout.rows} = ${layout.per_sheet} шт`],
        ['Аркушів', `${formatInt(layout.sheets - layout.overs)} + ${layout.overs} = ${formatInt(layout.sheets)}`],
        ['За розрахунком', formatInt(setup.calcSheets)],
        ['Заповнення', percent(layout.utilization)],
      ]
    : []
  return (
    <FormDialog
      title="Параметри розкладки"
      width={820}
      onClose={onClose}
      action={{ label: 'Застосувати', icon: <Check />, disabled: !fresh || (setup.row.state === 'ready' && same(p, setup.params)), run: () => attempt('Розкладку не змінено')(setParams(setup.row.id, p), (r) => (toast.success('Розкладку змінено', { description: `${r.order} · ${r.layout?.sheets ?? 0} арк` }), onClose())) }}
    >
      <div className="grid grid-cols-[320px_minmax(0,1fr)] phone:grid-cols-1 gap-6">
        <div className={cn('grid min-h-[440px] place-items-center rounded-lg bg-muted p-4 transition-opacity', q.isPlaceholderData && 'opacity-60')}>
          {layout ? <SheetPicture p={layout} maxW={275} maxH={390} /> : q.isError ? <span className="text-sm text-destructive">Програма не відповіла</span> : q.data ? <span className="text-sm font-medium text-destructive">Не вміщується на аркуш</span> : <Skeleton className="h-[390px] w-[275px]" />}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <ItemHead r={setup.row} sub={`вильоти ${layout?.bleed ?? 0} мм`} />
          <Field label="Аркуш">
            <Select value={p.sheetId} onValueChange={(sheetId) => set({ sheetId })}>
              <SelectTrigger className="w-full" aria-label="Аркуш">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {setup.sheets.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} · {s.w} × {s.h} мм
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <NumInput label="Відступ між виробами" unit="мм" min={0} value={p.gapMm} onChange={(gapMm) => set({ gapMm })} />
            <NumInput label="Запас" unit="арк" min={0} value={p.overs} onChange={(v) => set({ overs: Math.round(v) })} />
          </div>
          <Field label="Поворот" plain>
            <Segmented ariaLabel="Поворот" className="w-full [&>button]:flex-1 [&>button]:justify-center" value={p.turn} onChange={(turn) => set({ turn })} options={TURNS} />
          </Field>
          <dl className="num m-0 text-sm">
            {lines.map(([l, v]) => (
              <div key={l} className="flex justify-between gap-4 border-t py-2">
                <dt className="text-muted-foreground">{l}</dt>
                <dd className="m-0 font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <Button variant="ghost" className="self-start" disabled={same(p, setup.defaults)} onClick={() => setP(setup.defaults)}>
            <RotateCcw />
            Як у виробі
          </Button>
        </div>
      </div>
    </FormDialog>
  )
}
