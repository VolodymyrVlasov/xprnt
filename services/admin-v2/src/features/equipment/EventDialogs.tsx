import { Check, CircleAlert, ImageIcon, Plus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ApiError } from '@/lib/api'
import { inputClass } from '@/lib/fieldStyles'
import { cn } from '@/lib/utils'

import { type EventBody, useCreateEvent } from './api'
import { type PickedPhoto, uploadPhotos, useRevokeOnUnmount } from './photos'
import type { Currency, EquipmentStatus } from './types'

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/heic', 'image/heif']
const PHOTO_EXT = /\.(jpe?g|png|heic|heif)$/i
const PHOTO_MAX = 10 * 1024 * 1024
const COMMENT_MAX = 1000

/** «Фото»: several JPG / PNG / HEIC ≤ 10 МБ, chosen or dropped on the «+» tile (Equip-Event). */
export function PhotoField({ photos, onChange }: { photos: PickedPhoto[]; onChange: (p: PickedPhoto[]) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const add = (files: FileList | null) => {
    if (!files) return
    const ok: PickedPhoto[] = []
    for (const f of Array.from(files)) {
      if (!(PHOTO_TYPES.includes(f.type) || PHOTO_EXT.test(f.name))) {
        toast.error(`«${f.name}» — лише JPG, PNG або HEIC`)
        continue
      }
      if (f.size > PHOTO_MAX) {
        toast.error(`«${f.name}» більше 10 МБ`)
        continue
      }
      ok.push({ key: crypto.randomUUID(), file: f, preview: URL.createObjectURL(f) })
    }
    if (ok.length) onChange([...photos, ...ok])
  }
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs leading-4 font-medium text-field-label">Фото</span>
      <div className="flex flex-wrap gap-2">
        {photos.map((p) => (
          <span key={p.key} className="relative grid h-[66px] w-[88px] place-items-center overflow-hidden rounded-lg border bg-muted text-muted-foreground">
            {/\.(heic|heif)$/i.test(p.file.name) ? <ImageIcon className="size-4" /> : <img src={p.preview} alt={p.file.name} className="size-full object-cover" />}
            <button
              type="button"
              aria-label={`Прибрати «${p.file.name}»`}
              onClick={() => onChange(photos.filter((x) => x.key !== p.key))}
              className="absolute top-1 right-1 grid size-5 cursor-pointer place-items-center rounded-sm border-none bg-background p-0 text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </span>
        ))}
        <button
          type="button"
          aria-label="Додати фото"
          onClick={() => input.current?.click()}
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
          className={cn('grid h-[66px] w-[88px] cursor-pointer place-items-center rounded-lg border-[1.5px] border-dashed border-input bg-background text-muted-foreground', over && 'border-primary text-primary')}
        >
          <Plus className="size-4" />
        </button>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/heic,.heic,.heif" capture="environment" multiple hidden onChange={(e) => add(e.target.files)} />
      </div>
    </div>
  )
}

export function CommentField({ label, value, onChange, error, autoFocus }: { label: string; value: string; onChange: (v: string) => void; error?: string; autoFocus?: boolean }) {
  return (
    <Field label={label} error={error}>
      <textarea
        autoFocus={autoFocus}
        rows={3}
        maxLength={COMMENT_MAX}
        value={value}
        aria-label={label}
        aria-invalid={Boolean(error)}
        onChange={(e) => onChange(e.target.value)}
        className={cn(inputClass, 'h-auto min-h-[84px] resize-y pt-3.5 leading-5')}
      />
    </Field>
  )
}

export type EventKind = 'breakdown' | 'restored'

/** Equip-Event (Поломка) / Equip-Restore (Повернення в роботу). Events cannot be edited or deleted. */
export function EventDialog({ kind, machine, onClose }: { kind: EventKind | null; machine: { id: string; name: string } | null; onClose: () => void }) {
  return (
    <Dialog open={kind !== null && machine !== null} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="w-[560px] gap-4 sm:max-w-[560px]" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
        {kind && machine && <EventBodyForm key={`${kind}:${machine.id}`} kind={kind} machine={machine} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function EventBodyForm({ kind, machine, onClose }: { kind: EventKind; machine: { id: string; name: string }; onClose: () => void }) {
  const create = useCreateEvent()
  const [comment, setComment] = useState('')
  const [photos, setPhotos] = useState<PickedPhoto[]>([])
  const [cost, setCost] = useState('')
  const [currency, setCurrency] = useState<Currency>('UAH')
  const [errors, setErrors] = useState<{ comment?: string; cost?: string }>({})
  const [busy, setBusy] = useState(false)
  useRevokeOnUnmount(photos)
  const breakdown = kind === 'breakdown'

  const submit = async () => {
    const e: typeof errors = {}
    if (!comment.trim()) e.comment = breakdown ? 'Опишіть, що сталось' : 'Опишіть, що відремонтовано'
    const c = cost.trim() === '' ? 0 : Number(cost.replace(/\s/g, '').replace(',', '.'))
    if (!breakdown && !(c >= 0)) e.cost = 'Сума не може бути відʼємною'
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      const body: EventBody = breakdown ? { type: 'breakdown', comment: comment.trim(), photoIds: await uploadPhotos(photos) } : { type: 'restored', comment: comment.trim(), repairCost: c, currency }
      await create.mutateAsync({ equipmentId: machine.id, body })
      toast.success(breakdown ? `«${machine.name}» — у ремонті` : `«${machine.name}» знову працює`)
      onClose()
    } catch (err) {
      toast.error('Подію не створено', { description: err instanceof ApiError ? err.detail : undefined })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-xl leading-7">
          {breakdown ? 'Поломка' : 'Повернення в роботу'} · {machine.name}
        </DialogTitle>
        <DialogDescription className="sr-only">{breakdown ? 'Подія «Поломка»' : 'Подія «Повернення в роботу»'}</DialogDescription>
      </DialogHeader>
      <CommentField autoFocus label={breakdown ? 'Що сталось' : 'Що відремонтовано'} value={comment} onChange={setComment} error={errors.comment} />
      {breakdown ? (
        <PhotoField photos={photos} onChange={setPhotos} />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-2.5">
          <Field label="Вартість ремонту" error={errors.cost}>
            <Input inputMode="decimal" aria-label="Вартість ремонту" value={cost} aria-invalid={Boolean(errors.cost)} onChange={(e) => setCost(e.target.value)} />
          </Field>
          <Field label="Валюта">
            <Select value={currency} onValueChange={(v) => setCurrency(v as Currency)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['UAH', 'EUR', 'USD'] as Currency[]).map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
      )}
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Скасувати
        </Button>
        <Button onClick={() => void submit()} disabled={busy}>
          Створити
        </Button>
      </DialogFooter>
    </>
  )
}

// ---------------------------------------------------------------- «Створити на підставі» items (dropdown and context menu)

type MenuItemProps = { onSelect?: (e: Event) => void; disabled?: boolean; children?: React.ReactNode }
export interface BasisPrims {
  Item: React.ComponentType<MenuItemProps>
  Label: React.ComponentType<{ className?: string; children?: React.ReactNode }>
}

function Two({ title, sub }: { title: string; sub?: string }) {
  return (
    <span className="flex flex-col">
      <span>{title}</span>
      {sub && <span className="text-xs leading-4 text-muted-foreground">{sub}</span>}
    </span>
  )
}

/** Equip-Basis: «Поломка…» when the machine works, «Повернення в роботу…» when it is in repair; the other is disabled with the reason. */
export function BasisItems({ P, name, status, onPick, withLabel = true }: { P: BasisPrims; name: string; status: EquipmentStatus; onPick: (k: EventKind) => void; withLabel?: boolean }) {
  const working = status === 'working'
  return (
    <>
      {withLabel && <P.Label className="text-xs font-medium text-muted-foreground">На підставі {name} · F9</P.Label>}
      <P.Item disabled={!working} onSelect={() => onPick('breakdown')}>
        <CircleAlert />
        <Two title="Поломка…" sub={working ? undefined : 'Обладнання в ремонті'} />
      </P.Item>
      <P.Item disabled={working} onSelect={() => onPick('restored')}>
        <Check />
        <Two title="Повернення в роботу…" sub={working ? 'Обладнання працює' : undefined} />
      </P.Item>
    </>
  )
}
