import { LoaderCircle, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ApiError } from '@/lib/api'
import { inputClass } from '@/lib/fieldStyles'
import { cn } from '@/lib/utils'

import { uploadProductImage } from '../api'
import { PRODUCT_ICONS, productIcon, STATUS_LABEL, STATUSES, TEMPLATE_ICON, TEMPLATE_KEYS } from '../labels'
import { ProductGlyph } from './ProductGlyph'
import type { Category, Product, ProductStatus, ProductTemplate, TemplateKey } from '../types'

const NONE = '__none'
const MAX_PHOTO = 5 * 1024 * 1024
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']

/** «Основне» (Cnst-New, Cnst-Main, Cnst-Main-Icon): icon · Назва · Категорія · Шаблон · Опис · Стан */
export function MainTab({
  draft,
  isNew,
  imageUrl,
  templates,
  categories,
  onChange,
  onImage,
  onTemplate,
  nameError,
}: {
  draft: Product
  isNew: boolean
  imageUrl: string | null
  templates: ProductTemplate[]
  categories: Category[]
  onChange: (p: Partial<Product>) => void
  onImage: (img: { id: string; url: string } | null) => void
  onTemplate: (key: TemplateKey) => void
  nameError: string | null
}) {
  return (
    <section className="flex w-full max-w-[640px] flex-col gap-4 rounded-lg border bg-card p-5">
      <div className="flex items-start gap-2">
        <IconTile draft={draft} imageUrl={imageUrl} onIcon={(icon) => onChange({ icon })} onImage={onImage} />
        <Field label="Назва" className="flex-1" error={nameError}>
          <Input value={draft.name} onChange={(e) => onChange({ name: e.target.value })} aria-label="Назва" aria-invalid={Boolean(nameError) || undefined} maxLength={120} autoFocus={isNew} />
        </Field>
      </div>
      <Field label="Категорія">
        <Select value={draft.categoryId ?? NONE} onValueChange={(v) => onChange({ categoryId: v === NONE ? null : v })}>
          <SelectTrigger className="w-full" aria-label="Категорія">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE} disabled>
              Не вибрано
            </SelectItem>
            {categories.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Шаблон" hint={isNew ? undefined : 'Шаблон змінюють лише до першого збереження'}>
        <Select value={draft.templateKey ?? NONE} disabled={!isNew} onValueChange={(v) => v !== NONE && onTemplate(v as TemplateKey)}>
          <SelectTrigger className="w-full" aria-label="Шаблон">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE} disabled>
              Не вибрано
            </SelectItem>
            {TEMPLATE_KEYS.map((k) => {
              const Icon = TEMPLATE_ICON[k]
              return (
                <SelectItem key={k} value={k}>
                  <Icon />
                  {templates.find((t) => t.key === k)?.name ?? k}
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Опис" hint={draft.description.length > 900 ? `${draft.description.length} / 1000` : undefined}>
        <textarea value={draft.description} onChange={(e) => onChange({ description: e.target.value.slice(0, 1000) })} aria-label="Опис" rows={3} className={cn(inputClass, 'h-auto min-h-[84px] resize-y py-2.5')} />
      </Field>
      <Field label="Стан" hint={isNew ? 'Новий виріб — чернетка; стан змінюють після збереження' : draft.status === 'enabled' ? '«Увімкнено» діє після «Зберегти» і проходить перевірку' : undefined}>
        <Select value={draft.status} disabled={isNew} onValueChange={(v) => onChange({ status: v as ProductStatus })}>
          <SelectTrigger className="w-full" aria-label="Стан">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {STATUS_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </section>
  )
}

/** 40 × 40 tile: click → icon set + «Завантажити фото»; a photo can be dropped on the tile too */
function IconTile({ draft, imageUrl, onIcon, onImage }: { draft: Product; imageUrl: string | null; onIcon: (icon: string | null) => void; onImage: (img: { id: string; url: string } | null) => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const current = draft.icon ?? Object.entries(PRODUCT_ICONS).find(([, I]) => draft.templateKey && I === productIcon(null, draft.templateKey))?.[0] ?? null

  const upload = async (file: File | undefined) => {
    if (!file) return
    if (!PHOTO_TYPES.includes(file.type)) return void toast.error('Лише JPG, PNG або WebP')
    if (file.size > MAX_PHOTO) return void toast.error('Фото більше за 5 МБ')
    setBusy(true)
    try {
      onImage(await uploadProductImage(file))
      setOpen(false)
    } catch (e) {
      toast.error('Не вдалося завантажити фото', { description: e instanceof ApiError ? e.detail : undefined })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Іконка виробу"
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            void upload(e.dataTransfer.files[0])
          }}
          className={cn('mt-2 grid size-10 flex-none cursor-pointer place-items-center overflow-hidden rounded-md border bg-muted text-muted-foreground hover:bg-accent', open && 'border-primary text-primary', over && 'ring-2 ring-primary')}
        >
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : imageUrl ? <img src={imageUrl} alt="" className="size-full object-cover" /> : <ProductGlyph icon={draft.icon} template={draft.templateKey} className="size-4" />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[232px] p-0">
        <div className="grid grid-cols-5 gap-1 p-2">
          {Object.entries(PRODUCT_ICONS).map(([key, I]) => (
            <button
              key={key}
              type="button"
              aria-label={`Іконка ${key}`}
              aria-pressed={!imageUrl && current === key}
              onClick={() => {
                onIcon(key)
                onImage(null)
                setOpen(false)
              }}
              className={cn('grid size-10 cursor-pointer place-items-center rounded-md border border-transparent bg-transparent text-foreground hover:bg-accent', !imageUrl && current === key && 'border-primary text-primary')}
            >
              <I className="size-4" />
            </button>
          ))}
        </div>
        <div className="flex flex-col border-t p-1">
          <button type="button" onClick={() => input.current?.click()} className="flex h-9 cursor-pointer items-center gap-2 rounded-sm border-none bg-transparent px-2.5 text-sm hover:bg-accent">
            <Upload className="size-4" />
            Завантажити фото
          </button>
          {imageUrl && (
            <button
              type="button"
              onClick={() => {
                onImage(null)
                setOpen(false)
              }}
              className="flex h-9 cursor-pointer items-center gap-2 rounded-sm border-none bg-transparent px-2.5 text-sm text-destructive hover:bg-accent"
            >
              <Trash2 className="size-4" />
              Прибрати фото
            </button>
          )}
        </div>
        <input ref={input} type="file" accept={PHOTO_TYPES.join(',')} className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
      </PopoverContent>
    </Popover>
  )
}
