import { useQuery } from '@tanstack/react-query'
import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api, ApiError } from '@/lib/api'
import { TEMPLATE_ICON } from '@/lib/templateIcons'
import { cn } from '@/lib/utils'
import type { CatalogProduct, ProductListItem, TemplateId } from '@/types/catalog'

import { createProduct, useCategories, useTemplates } from './api'

/** Cnst-New: 7 template tiles, name (unique in category), category, «Почати з» → «Створити» → editor (Чернетка). */
export function NewProductDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (v: boolean) => void; onCreated: (p: CatalogProduct) => void }) {
  const templates = useTemplates()
  const categories = useCategories()
  const [tpl, setTpl] = useState<TemplateId>('sticker')
  const [name, setName] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [from, setFrom] = useState<string>('empty')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const sameTemplate = useQuery({
    queryKey: ['catalog', 'products', 'by-template', tpl],
    queryFn: ({ signal }) => api.get<{ items: ProductListItem[] }>('/catalog/products', { template: tpl, page_size: 100 }, signal),
    enabled: open,
  })
  const catId = category ?? categories.data?.find((c) => c.template === tpl)?.id ?? categories.data?.[0]?.id ?? ''

  const submit = async () => {
    if (!name.trim()) return setError('Вкажіть назву виробу')
    setBusy(true)
    setError(null)
    try {
      const p = await createProduct({ name: name.trim(), templateId: tpl, categoryId: catId, copyFromId: from === 'empty' ? null : from })
      setName('')
      setFrom('empty')
      onCreated(p)
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : 'Не вдалося створити виріб')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent className="w-[760px] gap-4 sm:max-w-[760px]">
        <DialogTitle className="text-xl leading-7 tracking-[-0.01em]">Новий виріб</DialogTitle>
        <DialogDescription className="sr-only">Виберіть шаблон розрахунку, назву й категорію</DialogDescription>
        <span className="text-[13px] font-medium">Шаблон розрахунку</span>
        <div role="radiogroup" aria-label="Шаблон розрахунку" className="grid grid-cols-4 gap-2.5">
          {(templates.data ?? []).map((t) => {
            const Icon = TEMPLATE_ICON[t.id]
            const on = tpl === t.id
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => {
                  setTpl(t.id)
                  setCategory(null)
                  setFrom('empty')
                }}
                className={cn('flex cursor-pointer flex-col items-start gap-1.5 rounded-[10px] border bg-background p-3 text-left', on && 'border-primary shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_15%,transparent)]')}
              >
                <span className={cn('grid size-7 place-items-center rounded-lg', on ? 'bg-primary/12 text-primary' : 'bg-muted text-muted-foreground')}>
                  <Icon className="size-4" />
                </span>
                <span className="font-medium">{t.name}</span>
                <span className="text-xs leading-4 text-muted-foreground">{t.examples}</span>
              </button>
            )
          })}
        </div>
        <div className="grid grid-cols-3 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Назва виробу</span>
            <Input autoFocus value={name} onChange={(e) => (setName(e.target.value), setError(null))} onKeyDown={(e) => e.key === 'Enter' && submit()} aria-invalid={Boolean(error) || undefined} placeholder="Етикетки в рулоні" />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Категорія</span>
            <Select value={catId} onValueChange={setCategory}>
              <SelectTrigger className="w-full" aria-label="Категорія">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(categories.data ?? []).map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">Почати з</span>
            <Select value={from} onValueChange={setFrom}>
              <SelectTrigger className="w-full" aria-label="Почати з">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="empty">Порожній виріб</SelectItem>
                {(sameTemplate.data?.items ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    Копія «{p.name}»
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {error && <span className="text-[13px] text-destructive">{error}</span>}
        <span className="text-xs text-muted-foreground">Шаблон після створення змінити не можна — лише «Дублювати як…» з іншим шаблоном.</span>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button disabled={busy} onClick={submit}>
            {busy && <LoaderCircle className="animate-spin" />}
            {busy ? 'Створюємо…' : 'Створити'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
