import { CircleAlert, LoaderCircle, Merge } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api'
import { formatInt, plural } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ContactView } from '@/types/clients'

import { mergeContacts, useContact } from './api'

const phone = (c: ContactView) => c.points.find((p) => p.kind === 'phone')?.value ?? null
const email = (c: ContactView) => c.points.find((p) => p.kind === 'email')?.value ?? null
const fmt = (p: string | null) => (p ? p.replace(/^\+380(\d{2})(\d{3})(\d{2})(\d{2})$/, '+380 $1 $2 $3 $4') : '—')

/**
 * «Обʼєднати 2 контакти» (Clients-Merge): two columns with radios per field (the record that stays,
 * ПІБ, phone, email, manager); lists (phones, companies, addresses) are merged; irreversible.
 */
export function MergeContactsDialog({ ids, onOpenChange, onMerged }: { ids: [string, string]; onOpenChange: (v: boolean) => void; onMerged: () => void }) {
  const a = useContact(ids[0])
  const b = useContact(ids[1])
  const [keep, setKeep] = useState<0 | 1 | null>(null)
  const [pick, setPick] = useState<Record<string, 0 | 1>>({})
  const [busy, setBusy] = useState(false)
  const cs = a.data && b.data ? ([a.data, b.data] as const) : null
  const k = keep ?? (cs && cs[1].orders_count > cs[0].orders_count ? 1 : 0)
  const val = (field: string) => pick[field] ?? k

  const rows: Array<{ key: string; label: string; get: (c: ContactView) => string | null }> = [
    { key: 'name', label: 'ПІБ', get: (c) => c.name },
    { key: 'phone', label: 'Основний телефон', get: phone },
    { key: 'email', label: 'Email', get: email },
    { key: 'manager', label: 'Менеджер', get: (c) => c.manager_name },
  ]

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[820px]">
        <DialogHeader>
          <DialogTitle>Обʼєднати 2 контакти</DialogTitle>
          <DialogDescription className="sr-only">Виберіть запис, що лишається, і значення полів</DialogDescription>
        </DialogHeader>
        {!cs ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <div className="overflow-hidden rounded-md border text-[13px]">
            <div className="grid grid-cols-[160px_1fr_1fr] phone:grid-cols-[84px_1fr_1fr] bg-muted">
              <span />
              {cs.map((c, i) => (
                <label key={c.id} className="flex cursor-pointer items-start gap-2 px-3 py-2.5">
                  <input type="radio" name="keep" checked={k === i} onChange={() => setKeep(i as 0 | 1)} className="mt-1 accent-[var(--primary)]" />
                  <span className="flex flex-col">
                    <b className="font-semibold">{c.name}</b>
                    <span className="text-xs text-muted-foreground">
                      {k === i ? 'лишається · ' : ''}з {c.since} · {formatInt(c.orders_count)} {plural(c.orders_count, ['замовлення', 'замовлення', 'замовлень'])}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {rows.map((r) => (
              <div key={r.key} className="grid grid-cols-[160px_1fr_1fr] phone:grid-cols-[84px_1fr_1fr] border-t">
                <span className="px-3 py-2.5 text-muted-foreground">{r.label}</span>
                {cs.map((c, i) => (
                  <label key={c.id} className={cn('flex cursor-pointer items-center gap-2 px-3 py-2.5', val(r.key) !== i && 'text-muted-foreground')}>
                    <input type="radio" name={r.key} checked={val(r.key) === i} onChange={() => setPick((p) => ({ ...p, [r.key]: i as 0 | 1 }))} className="accent-[var(--primary)]" />
                    {r.key === 'phone' ? <span className="num">{fmt(r.get(c))}</span> : (r.get(c) ?? '—')}
                  </label>
                ))}
              </div>
            ))}
            {[
              ['Телефони', [...new Set(cs.flatMap((c) => c.points.filter((p) => p.kind === 'phone').map((p) => fmt(p.value))))].join(' · ')],
              ['Компанії', [...new Set(cs.flatMap((c) => c.companies.map((x) => x.company.name)))].join(' · ') || '—'],
              ['Адреси', [...new Set(cs.flatMap((c) => c.addresses.map((x) => x.label)))].join(' · ') || '—'],
            ].map(([l, v]) => (
              <div key={l} className="grid grid-cols-[160px_1fr] phone:grid-cols-[84px_1fr] border-t">
                <span className="px-3 py-2.5 text-muted-foreground">{l}</span>
                <span className="flex items-center gap-2 px-3 py-2.5">
                  <Merge className="size-4 text-muted-foreground" />
                  усі: {v}
                </span>
              </div>
            ))}
          </div>
        )}
        <span className="flex items-center gap-1.5 text-[13px] text-destructive">
          <CircleAlert className="size-4" />
          Скасувати обʼєднання неможливо.
        </span>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button
            disabled={!cs || busy}
            onClick={async () => {
              if (!cs) return
              setBusy(true)
              try {
                const kept = cs[k]
                const drop = cs[k === 0 ? 1 : 0]
                const from = (f: string) => cs[val(f)]
                await mergeContacts({ keep_id: kept.id, drop_id: drop.id, name: from('name').name, phone: phone(from('phone')), email: email(from('email')), manager: from('manager').manager_name })
                toast.success(`Контакти обʼєднано · ${from('name').name}`, { description: 'Замовлення, компанії й адреси перенесено; подія в хронології' })
                onMerged()
              } catch (e) {
                toast.error('Не вдалося обʼєднати', { description: e instanceof ApiError ? e.detail : undefined })
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? <LoaderCircle className="animate-spin" /> : <Merge />}
            Обʼєднати
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
