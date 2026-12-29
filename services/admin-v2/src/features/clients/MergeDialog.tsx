import { CircleAlert, LoaderCircle, Merge } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api'
import { formatInt, plural } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { cn } from '@/lib/utils'
import type { ClientKind, CompanyView, ContactView } from '@/types/clients'

import { mergeClients, useCompany, useContact } from './api'

/** what the dialog shows of a contact or a company */
interface Side {
  id: string
  name: string
  since: string
  orders: number
  values: Record<string, string | null>
  lists: Record<string, string[]>
}

const point = (c: ContactView, kind: string) => c.points.find((p) => p.kind === kind)?.value ?? null
const contactSide = (c: ContactView): Side => ({
  id: c.id,
  name: c.name,
  since: c.since,
  orders: c.ordersCount,
  values: { name: c.name, phone: point(c, 'phone'), email: point(c, 'email'), manager: c.managerName },
  lists: { Телефони: c.points.filter((p) => p.kind === 'phone').map((p) => formatPhone(p.value)), Компанії: c.companies.map((x) => x.company.name), Адреси: c.addresses.map((a) => a.label) },
})
const companySide = (c: CompanyView): Side => ({
  id: c.id,
  name: c.name,
  since: c.since,
  orders: c.ordersCount,
  values: { name: c.name, code: c.code, email: c.email ?? null, phone: c.phone ?? null, iban: c.iban, manager: c.managerName },
  lists: { Контакти: c.members.map((x) => x.contact.name), Адреси: c.addresses.map((a) => a.label) },
})
const ROWS: Record<ClientKind, Array<[key: string, label: string]>> = {
  contacts: [['name', 'ПІБ'], ['phone', 'Основний телефон'], ['email', 'Email'], ['manager', 'Менеджер']],
  companies: [['name', 'Назва'], ['code', 'ЄДРПОУ / ІПН'], ['email', 'Email'], ['phone', 'Телефон'], ['iban', 'IBAN'], ['manager', 'Менеджер']],
}

/**
 * «Обʼєднати дублікати» (Clients-Merge): two columns with radios per field (the record that stays and the
 * values); lists (phones, links, addresses) are merged; irreversible.
 */
export function MergeDialog({ kind, ids, base = '', onOpenChange, onMerged }: { kind: ClientKind; /** see useContact */ base?: string; ids: [string, string]; onOpenChange: (v: boolean) => void; onMerged: (keptId: string) => void }) {
  const contacts = [useContact(kind === 'contacts' ? ids[0] : null, base).data, useContact(kind === 'contacts' ? ids[1] : null, base).data]
  const companies = [useCompany(kind === 'companies' ? ids[0] : null, base).data, useCompany(kind === 'companies' ? ids[1] : null, base).data]
  const [keep, setKeep] = useState<0 | 1 | null>(null)
  const [pick, setPick] = useState<Record<string, 0 | 1>>({})
  const [busy, setBusy] = useState(false)
  const sides = kind === 'contacts' ? contacts.flatMap((c) => (c ? [contactSide(c)] : [])) : companies.flatMap((c) => (c ? [companySide(c)] : []))
  const cs = sides.length === 2 ? sides : null
  // the longer history stays, then the older record
  const age = (s: Side) => s.since.split('.').reverse().join('')
  const k = keep ?? (cs && (cs[1].orders - cs[0].orders || (age(cs[1]) < age(cs[0]) ? 1 : 0)) > 0 ? 1 : 0)
  /** by default the value of the record that stays, unless it is empty */
  const val = (field: string): 0 | 1 => pick[field] ?? (cs && !cs[k].values[field] && cs[1 - k].values[field] ? ((1 - k) as 0 | 1) : k)
  const what = kind === 'contacts' ? 'контакти' : 'компанії'

  const merge = async () => {
    if (!cs) return
    setBusy(true)
    try {
      const kept = cs[k]
      await mergeClients(kind, { keepId: kept.id, mergeId: cs[1 - k].id, fields: ROWS[kind].map(([f]) => f).filter((f) => val(f) !== k) }, base)
      toast.success(`${kind === 'contacts' ? 'Контакти' : 'Компанії'} обʼєднано · ${cs[val('name')].name}`, { description: `Замовлення, ${kind === 'contacts' ? 'компанії' : 'контакти'} й адреси перенесено; подія в хронології` })
      onMerged(kept.id)
    } catch (e) {
      toast.error('Не вдалося обʼєднати', { description: e instanceof ApiError ? e.detail : undefined })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[820px]">
        <DialogHeader>
          <DialogTitle>Обʼєднати 2 {what}</DialogTitle>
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
                      {k === i ? 'лишається · ' : ''}з {c.since} · {formatInt(c.orders)} {plural(c.orders, ['замовлення', 'замовлення', 'замовлень'])}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {ROWS[kind].map(([key, label]) => (
              <div key={key} className="grid grid-cols-[160px_1fr_1fr] phone:grid-cols-[84px_1fr_1fr] border-t">
                <span className="px-3 py-2.5 text-muted-foreground">{label}</span>
                {cs.map((c, i) => (
                  <label key={c.id} className={cn('flex min-w-0 cursor-pointer items-center gap-2 px-3 py-2.5', val(key) !== i && 'text-muted-foreground')}>
                    <input type="radio" name={key} checked={val(key) === i} onChange={() => setPick((p) => ({ ...p, [key]: i as 0 | 1 }))} className="accent-[var(--primary)]" />
                    <span className={cn('min-w-0 break-words', key !== 'name' && key !== 'manager' && 'num')}>{key === 'phone' && c.values.phone ? formatPhone(c.values.phone) : (c.values[key] ?? '—')}</span>
                  </label>
                ))}
              </div>
            ))}
            {Object.keys(cs[0].lists).map((l) => (
              <div key={l} className="grid grid-cols-[160px_1fr] phone:grid-cols-[84px_1fr] border-t">
                <span className="px-3 py-2.5 text-muted-foreground">{l}</span>
                <span className="flex items-center gap-2 px-3 py-2.5">
                  <Merge className="size-4 flex-none text-muted-foreground" />
                  усі: {[...new Set(cs.flatMap((c) => c.lists[l]))].join(' · ') || '—'}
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
          <Button disabled={!cs || busy} onClick={() => void merge()}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Merge />}
            Обʼєднати
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
