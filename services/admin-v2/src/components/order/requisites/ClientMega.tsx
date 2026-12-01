import { ArrowRight, Building2, Check, FileText, Folder, History, Landmark, Layers, Mail, MapPin, MessageCircle, Pencil, Phone, Plus, ReceiptText, Search, UserRound, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { formatInt, formatMoney, plural } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'
import type { ClientCompany } from '@/types'

import { useCompanies } from './api'
import { MegaGrid3, MegaTop } from './MegaMenu'
import { Avatar, IcoTile, Line, SecHead } from './parts'
import type { ReqClient } from './types'

const phoneFmt = (p: string | null) => (p ? p.replace(/^\+380(\d{2})(\d{3})(\d{2})(\d{2})$/, '+380 $1 $2 $3 $4') : '—')

/** «Клієнт» mega-menu: card (Order-New-Mega) or search (Order-New-Mega-Edit). */
export function ClientMega({
  value,
  onChange,
  onCreate,
  editable,
}: {
  value: ReqClient | null
  onChange: (v: ReqClient) => void
  onCreate: () => void
  editable: boolean
}) {
  const [search, setSearch] = useState(!value)
  if (search || !value) return <ClientSearch value={value} onPick={(v) => (onChange(v), setSearch(false))} onBack={value ? () => setSearch(false) : undefined} onCreate={onCreate} />

  const c = value.company
  const contact = c.contacts.find((x) => x.id === value.contactId) ?? c.contacts[0]
  return (
    <>
      <MegaTop
        left={
          <>
            <Avatar name={c.name} size={44} tone="primary" />
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-base leading-6 font-semibold">{c.name}</span>
              <span className="flex items-center gap-2 text-xs leading-4 text-muted-foreground">
                {c.contract && (
                  <span className="inline-flex h-[22px] items-center gap-1 rounded-sm border bg-background px-2 font-medium text-foreground">
                    <FileText className="size-3" />
                    Договір
                  </span>
                )}
                клієнт з {c.since} · {formatInt(c.orders_count)} {plural(c.orders_count, ['замовлення', 'замовлення', 'замовлень'])}
              </span>
            </div>
          </>
        }
        right={
          editable && (
            <>
              <Button variant="ghost" size="icon-sm" aria-label="Змінити клієнта — пошук" title="Змінити клієнта (пошук)" onClick={() => setSearch(true)}>
                <Search />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Картка клієнта" title="Картка клієнта" onClick={() => notImplemented('Картка клієнта')}>
                <Pencil />
              </Button>
            </>
          )
        }
      />
      <MegaGrid3>
        <div className="flex flex-col gap-1.5 text-[13px]">
          <SecHead icon={<UserRound />}>Контакт</SecHead>
          <div className="flex items-center gap-2">
            <Avatar name={contact?.name ?? '?'} />
            <div className="flex min-w-0 flex-col">
              <span className="truncate">{contact?.name}</span>
              <span className="text-xs leading-4 text-muted-foreground">контактна особа{contact?.messengers[0] ? ` · ${contact.messengers[0]}` : ''}</span>
            </div>
          </div>
          {c.contacts.length > 1 && (
            <div className="flex flex-wrap gap-1">
              {c.contacts.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  onClick={() => onChange({ company: c, contactId: x.id })}
                  className={cn('h-6 cursor-pointer rounded-full border bg-background px-2 text-xs', x.id === contact?.id && 'border-primary text-primary')}
                >
                  {x.name}
                </button>
              ))}
            </div>
          )}
          <Line icon={<Phone />} copy={contact?.phone ?? undefined}>
            <span className="num">{phoneFmt(contact?.phone ?? null)}</span>
          </Line>
          {contact?.email && (
            <Line icon={<Mail />} copy={contact.email}>
              {contact.email}
            </Line>
          )}
          {contact && contact.messengers.length > 0 && <Line icon={<MessageCircle />}>{contact.messengers.join(' · ')}</Line>}
        </div>
        <div className="flex flex-col gap-1.5 text-[13px]">
          <SecHead icon={<Building2 />}>Платник</SecHead>
          <div>{c.name}</div>
          {c.edrpou && (
            <Line icon={<FileText />} copy={c.edrpou}>
              ЄДРПОУ <span className="num">{c.edrpou}</span>
            </Line>
          )}
          {c.iban && (
            <Line icon={<Landmark />} copy={c.iban}>
              <span className="num">{c.iban}</span>
            </Line>
          )}
          {c.address && <Line icon={<MapPin />}>{c.address}</Line>}
          <Line icon={<ReceiptText />}>{c.vat}</Line>
        </div>
        <div className="flex flex-col gap-1.5 text-[13px]">
          <SecHead icon={<Folder />}>Документи</SecHead>
          {[
            c.contract && { icon: <FileText />, title: `Договір ${c.contract.number}`, sub: `${c.contract.terms} · до ${c.contract.until}` },
            { icon: <History />, title: 'Історія замовлень', sub: `${formatInt(c.orders_count)} ${plural(c.orders_count, ['замовлення', 'замовлення', 'замовлень'])} · ${formatMoney(c.orders_sum, 0)}` },
            { icon: <ReceiptText />, title: 'Взаєморозрахунки', sub: c.contract ? `борг ${formatMoney(c.contract.debt, 0)} · ліміт ${formatMoney(c.contract.limit, 0)}` : 'боргу немає' },
            { icon: <Layers />, title: 'Зведені замовлення', sub: c.contract ? 'листопад 2026 · відкрите' : 'немає' },
          ]
            .filter(Boolean)
            .map((d) => {
              const doc = d as { icon: React.ReactNode; title: string; sub: string }
              return (
                <a
                  key={doc.title}
                  href="#"
                  onClick={(e) => {
                    e.preventDefault()
                    notImplemented(doc.title)
                  }}
                  className="-mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-foreground no-underline hover:bg-accent hover:no-underline"
                >
                  <IcoTile>{doc.icon}</IcoTile>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{doc.title}</span>
                    <span className="truncate text-xs leading-4 text-muted-foreground">{doc.sub}</span>
                  </span>
                  <ArrowRight className="size-4 text-muted-foreground" />
                </a>
              )
            })}
        </div>
      </MegaGrid3>
    </>
  )
}

/** Search mode: big field, 2-column results (recent + found; one card per contact), «Створити клієнта». */
function ClientSearch({
  value,
  onPick,
  onBack,
  onCreate,
}: {
  value: ReqClient | null
  onPick: (v: ReqClient) => void
  onBack?: () => void
  onCreate: () => void
}) {
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 200)
    return () => window.clearTimeout(t)
  }, [q])
  useEffect(() => input.current?.focus(), [])
  const res = useCompanies(debounced)
  const hits = useMemo(
    () => (res.data ?? []).flatMap((c: ClientCompany) => c.contacts.map((ct) => ({ c, ct }))).slice(0, 10),
    [res.data],
  )

  return (
    <>
      <MegaTop
        left={
          <>
            <IcoTile tone="primary">
              <Search />
            </IcoTile>
            <span className="text-base leading-6 font-semibold">{value ? 'Змінити клієнта' : 'Вибрати клієнта'}</span>
          </>
        }
        right={
          onBack && (
            <Button variant="ghost" size="icon-sm" aria-label="Назад до клієнта" onClick={onBack}>
              <X />
            </Button>
          )
        }
      />
      <div className="relative mb-3 flex items-center">
        <Search className="pointer-events-none absolute left-3 size-5 text-muted-foreground" />
        <input
          ref={input}
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setActive(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(0, Math.min(hits.length, a + (e.key === 'ArrowDown' ? 1 : -1))))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              const h = hits[active]
              if (h) onPick({ company: h.c, contactId: h.ct.id })
              else if (active === hits.length) onCreate()
            } else if (e.key === 'Escape' && onBack) {
              e.preventDefault()
              e.stopPropagation()
              onBack()
            }
          }}
          aria-label="Пошук клієнта: назва, ЄДРПОУ, контакт, телефон"
          placeholder="Назва, ЄДРПОУ, контакт, телефон"
          className="h-11 w-full rounded-md border border-input bg-background pr-3 pl-10 text-base shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
      </div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="anno">{debounced ? 'Знайдені' : 'Останні й знайдені'}</span>
        <span className="text-xs text-muted-foreground">↑↓ — вибір · Enter — підставити{onBack ? ' · Esc — назад до клієнта' : ''}</span>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
        {hits.map(({ c, ct }, i) => {
          const sel = value?.company.id === c.id && value.contactId === ct.id
          return (
            <button
              key={ct.id}
              type="button"
              onClick={() => onPick({ company: c, contactId: ct.id })}
              onMouseEnter={() => setActive(i)}
              className={cn(
                'flex cursor-pointer items-center gap-2.5 rounded-lg border bg-background px-2.5 py-2 text-left',
                (sel || active === i) && 'border-primary bg-primary/6',
              )}
            >
              <Avatar name={c.name} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{c.name}</span>
                <span className="num truncate text-xs leading-4 text-muted-foreground">
                  {ct.name} · {phoneFmt(ct.phone)}
                </span>
              </span>
              {sel && <Check className="size-4 text-primary" />}
            </button>
          )
        })}
        <button
          type="button"
          onClick={onCreate}
          onMouseEnter={() => setActive(hits.length)}
          className={cn('flex cursor-pointer items-center gap-2.5 rounded-lg border border-dashed bg-background px-2.5 py-2 text-left', active === hits.length && 'border-primary')}
        >
          <IcoTile tone="primary">
            <Plus />
          </IcoTile>
          <span>Створити клієнта</span>
        </button>
      </div>
      {debounced && !res.isFetching && hits.length === 0 && <p className="mt-2 text-[13px] text-muted-foreground">Нікого не знайдено — створіть нового клієнта.</p>}
    </>
  )
}
