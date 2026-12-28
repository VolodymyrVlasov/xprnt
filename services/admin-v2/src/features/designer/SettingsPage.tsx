import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, LoaderCircle, Plus, Trash2, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useCurrentUser } from '@/features/auth/authStore'
import { DragHandle } from '@/features/constructor/editor/panels/chrome'
import { SettingsTabs } from '@/features/system/SettingsTabs'
import { usePageTitle } from '@/lib/usePageTitle'
import { moveItem, useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'

import { designKeys, saveDesignSettings, uploadFont, useDesignSettings } from './api'
import { IconButton, NumField } from './fields'
import { loadFonts } from './fonts'
import type { DesignFont, DesignSettings } from './types'

/** what the editor can read; the shop chooses which of them the customers may upload */
const FORMATS: { label: string; all: string[] }[] = [
  { label: 'PNG', all: ['png'] },
  { label: 'JPG', all: ['jpg', 'jpeg'] },
  { label: 'PDF', all: ['pdf'] },
  { label: 'SVG', all: ['svg'] },
]
const SAMPLE = 'Карпати, їжак, ґава'

/** Система → Налаштування → «Редактор дизайну» (Pd-Set-Fonts): fonts, colours of texts, quality, files. */
export function SettingsPage() {
  usePageTitle('Редактор дизайну')
  if (useCurrentUser().role.role !== 'admin') return <ForbiddenPage />
  return <Settings />
}

function Settings() {
  const qc = useQueryClient()
  const saved = useDesignSettings()
  const [draft, setDraft] = useState<DesignSettings | null>(null)
  const [busy, setBusy] = useState(false)
  const s = draft ?? saved.data
  const set = (p: Partial<DesignSettings>) => s && setDraft({ ...s, ...p })
  const save = async () => {
    if (!draft) return
    setBusy(true)
    try {
      qc.setQueryData(designKeys.settings, await saveDesignSettings(draft))
      await qc.invalidateQueries({ queryKey: ['designs', 'fonts'] })
      setDraft(null)
      toast.success('Налаштування редактора збережено')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-5 pb-6">
      <div className="flex gap-2">
        <Button disabled={!draft || busy} onClick={() => void save()}>
          {busy && <LoaderCircle className="animate-spin" />}
          Зберегти зміни
        </Button>
        {draft && (
          <Button variant="ghost" disabled={busy} onClick={() => setDraft(null)}>
            Скасувати
          </Button>
        )}
      </div>
      <SettingsTabs value="designer" />
      {saved.isError ? (
        <div className="flex items-center gap-3">
          <span className="text-destructive">Не вдалося завантажити налаштування</span>
          <Button variant="outline" onClick={() => void saved.refetch()}>
            Спробувати ще раз
          </Button>
        </div>
      ) : !s ? (
        <Skeleton className="h-96" />
      ) : (
        <>
          <Fonts s={s} set={set} />
          <div className="grid grid-cols-3 phone:grid-cols-1 items-start gap-4">
            <TextColors s={s} set={set} />
            <Card title="Якість">
              <div className="grid grid-cols-2 gap-x-2 gap-y-4">
                <NumField label="Добра якість від" unit="dpi" min={s.lowDpi} max={1200} value={s.minDpi} onChange={(minDpi) => set({ minDpi: Math.round(minDpi) })} />
                <NumField label="Найменша якість" unit="dpi" min={36} max={s.minDpi} value={s.lowDpi} onChange={(lowDpi) => set({ lowDpi: Math.round(lowDpi) })} />
                <div className="col-span-2">
                  <NumField label="Найнижчі літери" digits={1} min={0.5} max={20} value={s.minCapMm} onChange={(minCapMm) => set({ minCapMm })} />
                </div>
              </div>
            </Card>
            <Card title="Файли й нанесення">
              <div className="grid grid-cols-2 gap-x-2 gap-y-4">
                <NumField label="Файл до" unit="МБ" min={1} max={2000} value={s.files.maxMb} onChange={(maxMb) => set({ files: { ...s.files, maxMb: Math.round(maxMb) } })} />
                <NumField label="Окремі нанесення від" min={0} max={300} value={s.joinMm} onChange={(joinMm) => set({ joinMm: Math.round(joinMm) })} />
                <fieldset className="col-span-2 m-0 flex flex-wrap gap-x-5 gap-y-2 border-0 p-0">
                  <legend className="mb-1.5 p-0 text-[13px] text-muted-foreground">Формати</legend>
                  {FORMATS.map((f) => {
                    const on = f.all.every((x) => s.files.formats.includes(x))
                    const rest = s.files.formats.filter((x) => !f.all.includes(x))
                    return (
                      <label key={f.label} className="flex cursor-pointer items-center gap-2 text-sm">
                        <Checkbox checked={on} disabled={on && !rest.length} onCheckedChange={(v) => set({ files: { ...s.files, formats: v ? [...rest, ...f.all] : rest } })} />
                        {f.label}
                      </label>
                    )
                  })}
                </fieldset>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section aria-label={title} className="overflow-hidden rounded-lg border bg-card">
    <h2 className="card-head m-0 text-sm font-semibold">{title}</h2>
    <div className="p-4 pt-5">{children}</div>
  </section>
)

interface PartProps {
  s: DesignSettings
  set: (p: Partial<DesignSettings>) => void
}
function Fonts({ s, set }: PartProps) {
  const { fonts } = s
  const [adding, setAdding] = useState(false)
  useQuery({ queryKey: ['designs', 'fonts', fonts.map((f) => f.id).join()], staleTime: Infinity, queryFn: () => loadFonts(fonts).then(() => true) })
  const sortable = useSortableList<string>({
    ids: fonts.map((f) => f.id),
    onMove: (id, to) => set({ fonts: moveItem(fonts, (f) => f.id === id, to) }),
    label: (id) => fonts.find((f) => f.id === id)?.name ?? '',
  })
  const patch = (id: string, p: Partial<DesignFont>) => set({ fonts: fonts.map((f) => (f.id === id ? { ...f, ...p } : f)) })
  const th = 'px-3 text-left'
  return (
    <section aria-label="Шрифти" className="overflow-hidden rounded-lg border bg-card">
      <div className="card-head justify-between">
        <h2 className="m-0 text-sm font-semibold">Шрифти</h2>
        <Button variant="outline" size="sm" className="bg-background" onClick={() => setAdding(true)}>
          <Plus />
          Додати шрифт
        </Button>
      </div>
      <table className="tbl tbl-sub w-full border-collapse text-sm">
        <thead>
          <tr>
            <th className="w-10" aria-label="Порядок" />
            <th className={th}>Шрифт</th>
            <th className={th}>Зразок</th>
            <th className={th}>Накреслення</th>
            <th className={th}>Літери</th>
            <th className="w-28 text-center">У редакторі</th>
            <th className="w-14" aria-label="Видалити" />
          </tr>
        </thead>
        <tbody>
          {fonts.map((f) => {
            const main = f.id === s.defaultFontId
            return (
              <tr key={f.id} {...sortable.itemProps(f.id)} className={cn('h-[52px] [&>td]:border-b', sortable.isDragging(f.id) && 'opacity-50')}>
                <td>
                  <DragHandle {...sortable.handleProps(f.id)} />
                </td>
                <td className="px-3">
                  <button type="button" disabled={!f.enabled} title={main ? 'Типовий шрифт' : 'Зробити типовим'} aria-pressed={main} onClick={() => set({ defaultFontId: f.id })} className="flex cursor-pointer items-center gap-2 border-none bg-transparent p-0 font-medium disabled:cursor-default">
                    {f.name}
                    {main && <Check className="size-4 text-muted-foreground" />}
                  </button>
                </td>
                <td className="px-3 text-xl whitespace-nowrap" style={{ fontFamily: `"${f.family}"`, fontWeight: f.weight }}>
                  {SAMPLE}
                </td>
                <td className="px-3">{f.styles}</td>
                <td className={cn('px-3', !f.ukrainian && 'text-warning')}>{f.ukrainian ? 'Українська' : 'Без української'}</td>
                <td className="text-center">
                  <Switch checked={f.enabled} disabled={main} aria-label={`${f.name} у редакторі`} onCheckedChange={(enabled) => patch(f.id, { enabled })} />
                </td>
                <td>
                  <IconButton label={`Видалити: ${f.name}`} disabled={main} onClick={() => set({ fonts: fonts.filter((x) => x.id !== f.id) })}>
                    <Trash2 />
                  </IconButton>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {adding && <AddFont onClose={() => setAdding(false)} onAdded={(f) => (setAdding(false), set({ fonts: [...fonts, f] }))} />}
    </section>
  )
}

function AddFont({ onClose, onAdded }: { onClose: () => void; onAdded: (f: DesignFont) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [licence, setLicence] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const pick = (f: File | undefined) => {
    if (!f) return
    setFile(f)
    setProblem(null)
  }
  const add = async () => {
    if (!file) return
    setBusy(true)
    try {
      onAdded(await uploadFont(file))
    } catch (e) {
      setProblem((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Додати шрифт</DialogTitle>
          <DialogDescription className="sr-only">Файл шрифту й дозвіл на друк</DialogDescription>
        </DialogHeader>
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            pick(e.dataTransfer.files[0])
          }}
          className="flex min-h-20 cursor-pointer items-center justify-center gap-3 rounded-md border-[1.5px] border-dashed border-input bg-background px-4 text-left"
        >
          <Upload className="size-5 flex-none text-muted-foreground" />
          {file ? (
            <span className="min-w-0 truncate font-medium">{file.name}</span>
          ) : (
            <span>
              <b className="font-medium">Перетягніть шрифт</b> або <span className="text-primary">виберіть файл</span>
              <span className="block text-xs text-muted-foreground">TTF, OTF, WOFF, WOFF2</span>
            </span>
          )}
        </button>
        <input ref={input} type="file" hidden accept=".ttf,.otf,.woff,.woff2" aria-label="Файл шрифту" onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))} />
        {problem && (
          <p role="alert" className="m-0 text-[13px] text-destructive">
            {problem}
          </p>
        )}
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={licence} onCheckedChange={(v) => setLicence(v === true)} />
          Ліцензія дозволяє друк на виробах для продажу
        </label>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Скасувати
          </Button>
          <Button disabled={!file || !licence || busy} onClick={() => void add()}>
            {busy && <LoaderCircle className="animate-spin" />}
            Додати
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function TextColors({ s, set }: PartProps) {
  const { colors } = s
  const [next, setNext] = useState<string | null>(null)
  const add = () => {
    if (next && !colors.includes(next)) set({ colors: [...colors, next] })
    setNext(null)
  }
  return (
    <Card title="Кольори тексту">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {colors.map((c) => (
            <button key={c} type="button" disabled={colors.length === 1} aria-label={`Прибрати колір ${c}`} title={`Прибрати ${c}`} onClick={() => set({ colors: colors.filter((x) => x !== c) })} className="group relative grid size-7 cursor-pointer place-items-center rounded-full border border-input p-0" style={{ background: c }}>
              <X className="size-3.5 text-white opacity-0 mix-blend-difference group-hover:opacity-100 group-focus-visible:opacity-100" />
            </button>
          ))}
          <label title="Додати колір" className="relative grid size-7 cursor-pointer place-items-center rounded-full border border-input bg-background has-focus-visible:outline-2 has-focus-visible:outline-ring" style={next ? { background: next } : undefined}>
            {!next && <Plus className="size-3.5" />}
            <input type="color" aria-label="Додати колір" value={next ?? '#888888'} onChange={(e) => setNext(e.target.value)} onBlur={add} className="absolute inset-0 size-full cursor-pointer opacity-0" />
          </label>
          {next && (
            <Button variant="ghost" size="sm" onClick={add}>
              Додати
            </Button>
          )}
        </div>
        <label className="flex cursor-pointer items-center gap-2.5 text-sm">
          <Switch checked={s.anyColor} onCheckedChange={(anyColor) => set({ anyColor })} />
          Довільний колір
        </label>
      </div>
    </Card>
  )
}
