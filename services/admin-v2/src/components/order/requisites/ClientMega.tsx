import { ArrowLeft, Building2, Check, CreditCard, FileText, Landmark, Layers, Mail, MessageCircle, Pencil, Plus, Search, Smartphone, Truck, UserRound, Users, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { DefaultMark } from '@/components/ui/field'
import { useOpenMerged } from '@/features/merged/api'
import { formatInt, formatMoney, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { getContact, useClientSearch, useCompanyView } from './api'
import { MegaTop } from './MegaMenu'
import { Avatar, IcoTile, Line, SecHead } from './parts'
import { defaultPayer, type ReqClient } from './types'

const phoneFmt = (p: string | null) => (p ? p.replace(/^\+380(\d{2})(\d{3})(\d{2})(\d{2})$/, '+380 $1 $2 $3 $4') : '—')
const MESSENGER: Record<string, string> = { viber: 'Viber', telegram: 'Telegram', whatsapp: 'WhatsApp' }

/**
 * «Контакт · Платник» mega-menu (Order-New-Mega, Order-New-Mega-Edit; specs/17-mclient):
 * two read-only cards — the only edit is the payer segment; pencils open the client screens;
 * the search icon switches to a two-column search (contacts · companies) with «Створити …» tiles
 * that open separate screens and come back to the order.
 */
export function ClientMega({
  value,
  onChange,
  onCreate,
  onOpenCard,
  editable,
}: {
  value: ReqClient | null
  onChange: (v: ReqClient) => void
  onCreate: (kind: 'contact' | 'company') => void
  onOpenCard: (path: string) => void
  editable: boolean
}) {
  const [search, setSearch] = useState(!value)
  if (search || !value)
    return <ClientSearch value={value} onPick={(v) => (onChange(v), setSearch(false))} onBack={value ? () => setSearch(false) : undefined} onCreate={onCreate} />

  const c = value.contact
  const phone = c.points.find((p) => p.kind === 'phone')?.value ?? null
  const email = c.points.find((p) => p.kind === 'email')?.value ?? null
  const messengers = [...new Set(c.points.filter((p) => MESSENGER[p.kind]).map((p) => MESSENGER[p.kind]))]
  const address = c.addresses.find((a) => a.isDefault) ?? c.addresses[0]
  const payer = c.companies.find((x) => x.company.id === value.payerCompanyId) ?? null
  const co = payer?.company

  return (
    <>
      <MegaTop
        left={
          <>
            <IcoTile tone="primary">
              <Users />
            </IcoTile>
            <span className="text-base leading-6 font-semibold">Контакт · Платник</span>
          </>
        }
        right={
          editable && (
            <Button variant="ghost" size="icon-sm" aria-label="Змінити контакт — пошук" title="Пошук" onClick={() => setSearch(true)}>
              <Search />
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 phone:grid-cols-1 gap-8">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <SecHead icon={<UserRound />}>Контакт</SecHead>
            <Button variant="ghost" size="icon-sm" aria-label="Картка контакту" title="Картка контакту" onClick={() => onOpenCard(`/clients/contacts/${c.id}`)}>
              <Pencil />
            </Button>
          </div>
          <div className="mb-1 flex items-center gap-2.5">
            <Avatar name={c.name} />
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{c.name}</span>
              <span className="text-xs leading-4 text-muted-foreground">
                клієнт з {c.since} · {formatInt(c.ordersCount)} {plural(c.ordersCount, ['замовлення', 'замовлення', 'замовлень'])}
              </span>
            </div>
          </div>
          {phone && (
            <Line icon={<Smartphone />} copy={phone}>
              <span className="num">{phoneFmt(phone)}</span>
            </Line>
          )}
          {email && (
            <Line icon={<Mail />} copy={email}>
              {email}
            </Line>
          )}
          {messengers.length > 0 && <Line icon={<MessageCircle />}>{messengers.join(' · ')}</Line>}
          {address && (
            <Line icon={<Truck />}>
              <span className="inline-flex items-center gap-1.5">
                {address.label}
                {address.isDefault && <DefaultMark />}
              </span>
            </Line>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <SecHead icon={<Building2 />}>Платник</SecHead>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Картка компанії"
              title={co ? 'Картка компанії' : 'Платник — сам контакт'}
              disabled={!co}
              onClick={() => co && onOpenCard(`/clients/companies/${co.id}`)}
            >
              <Pencil />
            </Button>
          </div>
          <Segmented<string>
            ariaLabel="Платник"
            value={value.payerCompanyId ?? 'self'}
            onChange={(v) => editable && onChange({ ...value, payerCompanyId: v === 'self' ? null : v })}
            className="mb-2 w-full [&>button]:min-w-0 [&>button]:truncate"
            options={[{ value: 'self', label: 'Особисто' }, ...c.companies.map((x) => ({ value: x.company.id, label: x.company.name }))]}
          />
          {co ? (
            <>
              <span className="text-[13px]">
                <b className="font-semibold">{co.name}</b>
                <span className="text-xs text-muted-foreground"> · {payer.role}</span>
              </span>
              {co.code && (
                <Line icon={<FileText />} copy={co.code}>
                  <span className="num">
                    {co.code.length === 8 ? 'ЄДРПОУ' : 'ІПН'} {co.code}
                  </span>
                </Line>
              )}
              {co.iban && (
                <Line icon={<Landmark />} copy={co.iban.replace(/\s/g, '')}>
                  <span className="num">{co.iban}</span>
                </Line>
              )}
              <Line icon={<CreditCard />}>
                {co.vat === null ? 'ПДВ не вказано' : co.vat ? 'Платник ПДВ' : 'Неплатник ПДВ'}
                {co.edo ? ' · Вчасно.ЕДО' : ''}
              </Line>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {co.contract && (
                  <Chip onClick={() => onOpenCard(`/clients/contracts/${co.contract!.id}`)}>
                    <FileText className="size-3.5" />
                    Договір № {co.contract.number.replace(/^№\s*/u, "")}
                  </Chip>
                )}
                {co.balance < 0 && (
                  <Chip danger onClick={() => onOpenCard(`/clients/companies/${co.id}`)}>
                    Борг {formatMoney(-co.balance, 0).replace(/\s₴$/u, '')}
                    {co.contract?.limit ? ` / ліміт ${formatMoney(co.contract.limit, 0)}` : ' ₴'}
                  </Chip>
                )}
                <MergedChips payer={co.name} onOpenCard={onOpenCard} />
              </div>
            </>
          ) : (
            <span className="text-[13px] text-muted-foreground">Платник — сам контакт, без реквізитів компанії.</span>
          )}
        </div>
      </div>
    </>
  )
}

function Chip({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'num inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border bg-background px-2 text-xs font-medium hover:bg-accent',
        danger && 'border-destructive/40 text-destructive',
      )}
    >
      {children}
    </button>
  )
}

/** Search mode: ПІБ / телефон / назва / ЄДРПОУ → «Контакти» · «Компанії» (a company → its contacts). */
function ClientSearch({
  value,
  onPick,
  onBack,
  onCreate,
}: {
  value: ReqClient | null
  onPick: (v: ReqClient) => void
  onBack?: () => void
  onCreate: (kind: 'contact' | 'company') => void
}) {
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 200)
    return () => window.clearTimeout(t)
  }, [q])
  const res = useClientSearch(debounced)
  const [companyId, setCompanyId] = useState<string | null>(null)
  const company = useCompanyView(companyId)
  const [active, setActive] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const contacts = res.data?.contacts ?? []
  const pickContact = async (id: string, payer?: string) => {
    setBusy(id)
    try {
      const c = await getContact(id)
      onPick({ contact: c, payerCompanyId: payer !== undefined ? payer : defaultPayer(c) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <MegaTop
        left={
          <>
            <IcoTile tone="primary">
              <Search />
            </IcoTile>
            <span className="text-base leading-6 font-semibold">{value ? 'Змінити контакт' : 'Контакт · Платник'}</span>
          </>
        }
        right={
          onBack && (
            <Button variant="ghost" size="icon-sm" aria-label="Назад до контакту" onClick={onBack}>
              <X />
            </Button>
          )
        }
      />
      <label className="mb-3 flex h-11 items-center gap-2 rounded-md border border-input-soft bg-background px-3.5 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
        <Search className="size-4 text-muted-foreground" />
        <input
          ref={input}
          autoFocus
          value={q}
          onChange={(e) => (setQ(e.target.value), setActive(0), setCompanyId(null))}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((i) => Math.max(0, Math.min(contacts.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))))
            } else if (e.key === 'Enter' && contacts[active]) {
              e.preventDefault()
              void pickContact(contacts[active].id)
            } else if (e.key === 'Escape' && onBack) {
              e.preventDefault()
              e.stopPropagation()
              onBack()
            }
          }}
          placeholder="ПІБ, телефон, назва компанії або ЄДРПОУ"
          aria-label="Пошук контакту або компанії"
          className="min-w-0 flex-1 border-none bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
        />
      </label>

      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="anno">Контакти</span>
          {contacts.map((c, i) => {
            const sel = value?.contact.id === c.id
            return (
              <button
                key={c.id}
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => void pickContact(c.id)}
                aria-busy={busy === c.id || undefined}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-md border bg-background px-3 py-2 text-left',
                  (sel || i === active) && 'border-primary bg-primary/5',
                )}
              >
                <Avatar name={c.name} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{c.name}</span>
                  <span className="num truncate text-xs leading-4 text-muted-foreground">
                    {phoneFmt(c.phone)} · {c.companies.length ? c.companies.join(', ') : 'особисто'}
                  </span>
                </span>
                {sel && <Check className="size-4 text-primary" />}
              </button>
            )
          })}
          {res.data && contacts.length === 0 && <span className="px-1 py-2 text-[13px] text-muted-foreground">Контактів не знайдено</span>}
          <CreateTile onClick={() => onCreate('contact')}>Створити контакт</CreateTile>
        </div>

        <div className="flex flex-col gap-1.5">
          {companyId ? (
            <>
              <button type="button" onClick={() => setCompanyId(null)} className="anno flex cursor-pointer items-center gap-1 border-none bg-transparent p-0 text-left hover:text-foreground">
                <ArrowLeft className="size-3.5" />
                {company.data?.name ?? 'Компанія'} · контакти
              </button>
              {company.data?.members.map((m) => (
                <button
                  key={m.contact.id}
                  type="button"
                  onClick={() => void pickContact(m.contact.id, companyId)}
                  className="flex cursor-pointer items-center gap-3 rounded-md border bg-background px-3 py-2 text-left hover:border-primary"
                >
                  <Avatar name={m.contact.name} />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{m.contact.name}</span>
                    <span className="truncate text-xs leading-4 text-muted-foreground">{m.role}</span>
                  </span>
                </button>
              ))}
              {company.data && company.data.members.length === 0 && <span className="px-1 py-2 text-[13px] text-muted-foreground">У компанії ще немає контактів</span>}
            </>
          ) : (
            <>
              <span className="anno">Компанії</span>
              {(res.data?.companies ?? []).map((co) => (
                <button
                  key={co.id}
                  type="button"
                  onClick={() => setCompanyId(co.id)}
                  className="flex cursor-pointer items-center gap-3 rounded-md border bg-background px-3 py-2 text-left hover:border-primary"
                >
                  <IcoTile>
                    <Building2 />
                  </IcoTile>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{co.name}</span>
                    <span className="num truncate text-xs leading-4 text-muted-foreground">
                      {co.code ? `${co.code.length === 8 ? 'ЄДРПОУ' : 'ІПН'} ${co.code} · ` : ''}
                      {co.contactsCount} {plural(co.contactsCount, ['контакт', 'контакти', 'контактів'])}
                    </span>
                  </span>
                </button>
              ))}
              {res.data && res.data.companies.length === 0 && <span className="px-1 py-2 text-[13px] text-muted-foreground">Компаній не знайдено</span>}
              <CreateTile onClick={() => onCreate('company')}>Створити компанію</CreateTile>
            </>
          )}
        </div>
      </div>
    </>
  )
}

function CreateTile({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-12 cursor-pointer items-center gap-3 rounded-md border border-dashed bg-background px-3 text-left font-medium text-primary hover:bg-primary/5"
    >
      <span className="grid size-7 place-items-center rounded-md bg-primary/10">
        <Plus className="size-4" />
      </span>
      {children}
    </button>
  )
}

/** open super-orders of the payer */
function MergedChips({ payer, onOpenCard }: { payer: string; onOpenCard: (path: string) => void }) {
  return (useOpenMerged(payer).data ?? []).map((m) => (
    <Chip key={m.number} onClick={() => onOpenCard(`/super-orders/${encodeURIComponent(m.number)}`)}>
      <Layers className="size-3.5" />
      Зведене {m.number}
    </Chip>
  ))
}
