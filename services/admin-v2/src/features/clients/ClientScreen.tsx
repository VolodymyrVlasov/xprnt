import { useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Building2, Check, ChevronDown, ChevronRight, CircleAlert, ExternalLink, FileText, History, Link2, LoaderCircle, Merge, Plus, Printer, Search, TrendingUp, Unlink, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'

import { HistorySheet } from '@/components/shared/HistorySheet'
import { StateBlock } from '@/components/shared/StateBlock'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DefaultMark, Field } from '@/components/ui/field'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useClientContract } from '@/features/contracts/api'
import { NewContractDialog } from '@/features/contracts/dialogs'
import { PAY_LABEL, STATE_LABEL } from '@/features/contracts/model'
import { OfferAcceptedDialog } from '@/features/contracts/OfferDialog'
import { openPrint } from '@/features/print-forms/api'
import { ApiError } from '@/lib/api'
import { bankOf } from '@/lib/bank'
import { REAL_CLIENTS, REAL_ORDERS } from '@/lib/env'
import { formatDate, formatMoney } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { formatPhone } from '@/lib/phone'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'
import type { ClientKind, Company, CompanyView, Contact, ContactPoint, ContactView, DeliveryAddress } from '@/types/clients'

import { createClient, edrLookup, findDuplicates, saveCompany, saveContact, setMember, useClientHistory, useClientOrders, useClientSearch, useCompany, useContact } from './api'
import { MergeDialog } from './MergeDialog'
import { ClientAvatar, Messengers } from './parts'

/** sample contracts, which come to the server with the orders, do not know real clients */
const NO_CONTRACTS = REAL_CLIENTS && !REAL_ORDERS
const ROLES = ['контактна особа', 'директор', 'бухгалтер', 'власник', 'менеджер із закупівель']

interface ContactDraft {
  first: string
  last: string
  phones: string[]
  telegram: string | null
  emails: string[]
  addresses: DeliveryAddress[]
  /** viber / whatsapp points are kept as they are */
  rest: ContactPoint[]
}
interface CompanyDraft {
  code: string
  name: string
  fullName: string
  address: string
  email: string
  phone: string
  iban: string
  vat: boolean
  tax: 'single' | 'general' | null
  edo: boolean
  addresses: DeliveryAddress[]
}

const contactDraft = (c?: Contact | null, name = ''): ContactDraft => {
  const [first = '', ...last] = (c?.name ?? name).split(' ')
  return {
    first,
    last: last.join(' '),
    phones: c ? c.points.filter((p) => p.kind === 'phone').map((p) => p.value) : [''],
    telegram: c?.points.find((p) => p.kind === 'telegram' && p.value.startsWith('@'))?.value ?? null,
    emails: c ? c.points.filter((p) => p.kind === 'email').map((p) => p.value) : [],
    addresses: c?.addresses ?? [],
    rest: c ? c.points.filter((p) => p.kind === 'viber' || p.kind === 'whatsapp' || (p.kind === 'telegram' && !p.value.startsWith('@'))) : [],
  }
}
const contactPayload = (d: ContactDraft) => ({
  name: `${d.first.trim()} ${d.last.trim()}`.trim(),
  points: [...d.phones.filter(Boolean).map((v) => ({ kind: 'phone' as const, value: v })), ...(d.telegram ? [{ kind: 'telegram' as const, value: d.telegram }] : []), ...d.emails.filter(Boolean).map((v) => ({ kind: 'email' as const, value: v })), ...d.rest],
  addresses: d.addresses,
})
const companyDraft = (c?: Company | null): CompanyDraft => ({
  code: c?.code ?? '',
  name: c?.name ?? '',
  fullName: c?.fullName ?? '',
  address: c?.address ?? '',
  email: c?.email ?? '',
  phone: c?.phone ?? '',
  iban: c?.iban ?? '',
  vat: c ? c.vat === true : true,
  tax: c?.tax ?? null,
  edo: c?.edo ?? false,
  addresses: c?.addresses ?? [],
})
const companyPayload = (d: CompanyDraft): Partial<Company> & { name: string } => ({
  name: d.name.trim(),
  fullName: d.fullName,
  code: d.code || null,
  address: d.address,
  email: d.email || null,
  phone: d.phone || null,
  iban: d.iban || null,
  vat: d.vat,
  tax: d.tax,
  edo: d.edo,
  addresses: d.addresses,
})

/**
 * Client screen — ONE component for a contact and a company (/clients/new, /clients/contacts/:id,
 * /clients/companies/:id; Client-New / Client-View / Client-Collapsed / Client-Company): the edited record
 * on the left (expanded), direct links on the right (collapsed), one expanded block per column.
 */
export function ClientScreen() {
  const { id = '' } = useParams()
  const location = useLocation()
  const [params] = useSearchParams()
  const mode: 'new' | 'contacts' | 'companies' = location.pathname.startsWith('/clients/new') ? 'new' : location.pathname.startsWith('/clients/companies') ? 'companies' : 'contacts'
  const contactQ = useContact(mode === 'contacts' ? id : null)
  const companyQ = useCompany(mode === 'companies' ? id : null)
  const data = mode === 'contacts' ? contactQ.data : mode === 'companies' ? companyQ.data : null
  // a merged record answers with the one that was kept
  const movedTo = data && data.id !== id ? `/clients/${mode}/${data.id}` : null
  const failed = contactQ.error ?? companyQ.error
  if (movedTo) return <Navigate to={movedTo} replace />
  if (mode !== 'new' && !data && failed)
    return <StateBlock tone="error" icon={<CircleAlert />} title={failed instanceof ApiError && failed.status === 404 ? failed.detail : 'Не вдалося завантажити клієнта'} />
  if (mode !== 'new' && !data)
    return (
      <div className="grid flex-1 grid-cols-[1.45fr_1fr] phone:grid-cols-1 phone:flex-none gap-4">
        <Skeleton className="h-[480px]" />
        <Skeleton className="h-[240px]" />
      </div>
    )
  return (
    <Screen
      key={`${mode}-${id}-${data ? 'loaded' : 'new'}-${(location.state as { merged?: number } | null)?.merged ?? ''}`}
      mode={mode}
      contact={mode === 'contacts' ? (data as ContactView) : null}
      company={mode === 'companies' ? (data as CompanyView) : null}
      newKind={(params.get('kind') as 'contact' | 'company') ?? 'contact'}
      newName={params.get('name') ?? ''}
      returnTo={(location.state as { returnTo?: string } | null)?.returnTo ?? null}
    />
  )
}

function Screen({
  mode,
  contact,
  company,
  newKind,
  newName,
  returnTo,
}: {
  mode: 'new' | 'contacts' | 'companies'
  contact: ContactView | null
  company: CompanyView | null
  newKind: 'contact' | 'company'
  newName: string
  returnTo: string | null
}) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const location = useLocation()
  // the edited (left) record is a contact unless we are on a company or creating a company
  const leftIsCompany = mode === 'companies' || (mode === 'new' && newKind === 'company')
  const [c, setC] = useState<ContactDraft>(() => contactDraft(contact, leftIsCompany ? '' : newName))
  const [co, setCo] = useState<CompanyDraft>(() => companyDraft(company))
  const [dirty, setDirty] = useState(false)
  const [leftOpen, setLeftOpen] = useState(true)
  const [rightOpen, setRightOpen] = useState<string | null>(mode === 'new' ? (leftIsCompany ? 'new-contact' : null) : null)
  const [newCompany, setNewCompany] = useState<CompanyDraft | null>(null)
  const [newContact, setNewContact] = useState<ContactDraft | null>(mode === 'new' && leftIsCompany ? contactDraft(null) : null)
  const [roles, setRoles] = useState<Record<string, { role: string; isMain: boolean }>>({})
  const [tab, setTab] = useState<'data' | 'orders' | 'related'>('data')
  const [busy, setBusy] = useState(false)
  const [merge, setMerge] = useState<[string, string] | null>(null)
  const [dupBlock, setDupBlock] = useState<string | null>(null)
  /** «Це інша людина»: the server saves the same phone or code only with it */
  const [notDuplicate, setNotDuplicate] = useState(false)
  const dupShown = useRef<string | null>(null)

  const title = leftIsCompany ? co.name || 'Нова компанія' : `${c.first} ${c.last}`.trim() || 'Новий клієнт'
  usePageTitle(mode === 'new' ? (leftIsCompany ? 'Нова компанія' : 'Новий клієнт') : title)
  const editC = (p: Partial<ContactDraft>) => (setC((x) => ({ ...x, ...p })), setDirty(true))
  const editCo = (p: Partial<CompanyDraft>) => (setCo((x) => ({ ...x, ...p })), setDirty(true))

  const related = leftIsCompany ? (company?.members ?? []).map((m) => ({ id: m.contact.id, name: m.contact.name, phone: m.contact.points.find((p) => p.kind === 'phone')?.value ?? null, kinds: (['viber', 'telegram', 'whatsapp'] as const).filter((k) => m.contact.points.some((p) => p.kind === k)), role: m.role, isMain: m.isMain, entity: m.contact as Contact | Company })) : (contact?.companies ?? []).map((x) => ({ id: x.company.id, name: x.company.name, phone: x.company.phone ?? null, kinds: [] as Array<'viber' | 'telegram' | 'whatsapp'>, role: x.role, isMain: x.isMain, entity: x.company as Contact | Company }))
  const kind = leftIsCompany ? 'companies' : 'contacts'
  const recordId = contact?.id ?? company?.id ?? null
  const likeThis = contact?.duplicateOf ?? company?.duplicateOf ?? null
  const ordersQ = useClientOrders(kind, recordId)
  const [historyOpen, setHistoryOpen] = useState(false)
  const historyQ = useClientHistory(kind, historyOpen ? recordId : null)

  // duplicates: right away when a phone, an e-mail or a code is entered, and again on save
  const checkDuplicates = async (q: { phone?: string; email?: string; code?: string }) => {
    const enough = (q.phone ?? '').replace(/\D/g, '').length >= 10 || (q.email ?? '').includes('@') || (q.code ?? '').length >= 8
    if (!enough) return
    // only a hint: the server checks again when the record is saved
    const [h] = await findDuplicates(kind, { ...q, name: leftIsCompany ? co.name : `${c.first} ${c.last}`.trim(), exclude: recordId ?? undefined }).catch(() => [])
    if (!h || dupShown.current === h.id) return
    dupShown.current = h.id
    setNotDuplicate(false)
    if (h.exact) setDupBlock(h.id)
    toast.warning(leftIsCompany ? 'Схожа компанія вже є' : 'Схожий контакт уже є', {
      id: 'duplicate',
      duration: Infinity,
      description: [h.name, h.phone && formatPhone(h.phone), h.code, h.companies[0]].filter(Boolean).join(' · '),
      action: { label: 'Порівняти', onClick: () => (recordId ? setMerge([recordId, h.id]) : navigate(`/clients/${kind}/${h.id}`)) },
      cancel: { label: leftIsCompany ? 'Це інша компанія' : 'Це інша людина', onClick: () => (setDupBlock(null), setNotDuplicate(true)) },
    })
  }

  const edr = async (code: string) => {
    try {
      const r = await edrLookup(code)
      editCo({ name: r.name, fullName: r.fullName, address: r.address, vat: r.vat })
      toast.success('Знайдено в ЄДР · поля заповнено', {
        description: r.head ? `Керівник: ${r.head}` : undefined,
        action: r.head
          ? {
              label: 'Додати керівника як контакт',
              onClick: () => {
                setNewContact(contactDraft(null, r.head!.split(' ').slice(0, 2).reverse().join(' ')))
                setRightOpen('new-contact')
              },
            }
          : undefined,
      })
    } catch {
      toast('Немає в ЄДР', { description: 'Заповніть реквізити вручну' })
    }
  }

  const save = async (andReturn: boolean) => {
    if (dupBlock) return void toast.error('Спершу виберіть дію щодо дубля', { description: `«Порівняти» або «${leftIsCompany ? 'Це інша компанія' : 'Це інша людина'}»` })
    if (!leftIsCompany && !c.first.trim()) return void toast.error('Вкажіть імʼя контакту')
    if (leftIsCompany && !co.name.trim()) return void toast.error('Вкажіть назву компанії')
    setBusy(true)
    try {
      let contactId = contact?.id ?? null
      let companyId = company?.id ?? null
      const ignoreDuplicates = notDuplicate || undefined
      if (mode === 'new') {
        const created = leftIsCompany
          ? await createClient({ company: { ...companyPayload(co), ignoreDuplicates }, contact: newContact && newContact.first.trim() ? contactPayload(newContact) : undefined })
          : await createClient({ contact: { ...contactPayload(c), ignoreDuplicates }, company: newCompany && newCompany.name.trim() ? companyPayload(newCompany) : undefined })
        contactId = created.contactId
        companyId = created.companyId
      } else if (leftIsCompany) {
        setCo(companyDraft(await saveCompany(company!.id, { ...companyPayload(co), ignoreDuplicates })))
        if (newContact?.first.trim()) {
          await createClient({ contact: contactPayload(newContact), linkCompanyId: company!.id })
          setNewContact(null)
        }
      } else {
        setC(contactDraft(await saveContact(contact!.id, { ...contactPayload(c), ignoreDuplicates })))
        if (newCompany?.name.trim()) {
          await createClient({ company: companyPayload(newCompany), linkContactId: contact!.id })
          setNewCompany(null)
        }
      }
      for (const [rid, v] of Object.entries(roles)) await setMember(leftIsCompany ? { contactId: rid, companyId: companyId!, role: v.role, isMainContact: v.isMain } : { contactId: contactId!, companyId: rid, ...v })
      setRoles({})
      setNotDuplicate(false)
      toast.dismiss('duplicate')
      await qc.invalidateQueries({ queryKey: ['clients'] })
      setDirty(false)
      toast.success(mode === 'new' ? (leftIsCompany ? 'Компанію створено' : 'Контакт створено') : 'Зміни збережено')
      if (andReturn && returnTo) navigate(returnTo, { state: { pick: { contactId: contactId!, payerCompanyId: leftIsCompany ? companyId : (companyId ?? undefined) } } })
      else if (mode === 'new') navigate(leftIsCompany ? `/clients/companies/${companyId}` : `/clients/contacts/${contactId}`, { replace: true })
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        dupShown.current = null
        void (leftIsCompany ? checkDuplicates({ code: co.code }) : Promise.all([...c.phones.map((phone) => ({ phone })), ...c.emails.map((email) => ({ email }))].map(checkDuplicates)))
      }
      toast.error('Не вдалося зберегти', { description: e instanceof ApiError ? e.detail : e instanceof Error ? e.message : undefined })
    } finally {
      setBusy(false)
    }
  }

  const refresh = () => qc.invalidateQueries({ queryKey: ['clients'] })
  const unlink = async (rid: string) => {
    try {
      const until = format(new Date(), 'yyyy-MM-dd')
      await setMember({ contactId: leftIsCompany ? rid : contact!.id, companyId: leftIsCompany ? company!.id : rid, until })
      toast.success('Звʼязок завершено', { description: `до ${format(new Date(), 'dd.MM.yyyy')} · історія лишається` })
    } catch (e) {
      toast.error('Не вдалося відвʼязати', { description: e instanceof ApiError ? e.detail : undefined })
    }
    await refresh()
  }
  const linkTo = async (rid: string) => {
    try {
      await setMember({ contactId: leftIsCompany ? rid : contact!.id, companyId: leftIsCompany ? company!.id : rid })
      toast.success('Привʼязано')
    } catch (e) {
      toast.error('Не вдалося привʼязати', { description: e instanceof ApiError ? e.detail : undefined })
    }
    await refresh()
  }

  const returnLabel = returnTo ? (returnTo.match(/^\/orders\/([^/]+)$/)?.[1] && returnTo !== '/orders/new' ? returnTo.split('/')[2] : 'замовлення') : null

  return (
    <>
      <div className="flex min-h-9 flex-none items-center gap-2">
        {returnTo ? (
          <Button onClick={() => void save(true)} disabled={busy}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Check />}
            Зберегти й повернутися в {returnLabel}
          </Button>
        ) : mode === 'new' ? (
          <Button onClick={() => void save(false)} disabled={busy}>
            {busy ? <LoaderCircle className="animate-spin" /> : <Check />}
            Зберегти
          </Button>
        ) : (
          <Button onClick={() => navigate('/orders/new')}>
            <Plus />
            Нове замовлення
          </Button>
        )}
        {returnTo ? (
          <Button variant="ghost" onClick={() => navigate(returnTo)}>
            Скасувати
          </Button>
        ) : (
          mode !== 'new' && (
            <Button variant="outline" disabled={!dirty || busy} onClick={() => void save(false)}>
              <Check />
              Зберегти
            </Button>
          )
        )}
        {mode !== 'new' && (
          <div role="tablist" className="inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-[3px]">
            {(
              [
                ['data', 'Дані', null],
                ['orders', 'Замовлення', ordersQ.data?.length ?? (leftIsCompany ? company?.ordersCount : contact?.ordersCount) ?? 0],
                ['related', leftIsCompany ? 'Контакти' : 'Компанії', related.length],
              ] as const
            ).map(([k, l, n]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn('inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-md border-none px-2.5 text-[13px] font-medium text-muted-foreground', tab === k ? 'bg-background text-foreground shadow-xs' : 'bg-transparent')}>
                {l}
                {n !== null && <span className="num inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px]">{n}</span>}
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex gap-1">
          <Button variant="ghost" size="icon" aria-label="Акт звірки" title="Акт звірки" disabled={mode === 'new' || NO_CONTRACTS} onClick={() => openPrint({ type: 'client', clientId: (leftIsCompany ? company?.id : contact?.id)!, name: title })}>
            <Printer />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Хронологія" title="Хронологія" disabled={mode === 'new'} onClick={() => setHistoryOpen(true)}>
            <History />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Звіти" title="Звіти по клієнту" onClick={() => notImplemented('Аналітика по клієнту')}>
            <TrendingUp />
          </Button>
          {likeThis ? (
            <Button variant="ghost" size="icon" aria-label="Обʼєднати з…" title="Обʼєднати зі схожим записом" onClick={() => setMerge([recordId!, likeThis])}>
              <Merge />
            </Button>
          ) : (
            <PickClient kind={kind} exclude={recordId} onPick={(rid) => setMerge([recordId!, rid])}>
              <Button variant="ghost" size="icon" aria-label="Обʼєднати з…" title="Обʼєднати з…" disabled={mode === 'new'}>
                <Merge />
              </Button>
            </PickClient>
          )}
        </div>
      </div>

      {tab === 'orders' ? (
        <section className="min-h-0 flex-1 overflow-auto rounded-lg border bg-card">
          <table className="tbl num w-full border-collapse text-sm">
            <thead>
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:h-10 [&>th]:border-b [&>th]:bg-muted [&>th]:px-3 [&>th]:text-left [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground">
                <th>Замовлення</th>
                <th>Вироби</th>
                <th>Стан</th>
                <th className="!text-right">Сума</th>
              </tr>
            </thead>
            <tbody>
              {(ordersQ.data ?? []).map((o) => (
                <tr key={o.id} onClick={() => navigate(o.status ? `/orders/${o.number}` : `/orders/baf/${o.id}`)} className="cursor-pointer hover:bg-accent/60 [&>td]:h-12 [&>td]:border-b [&>td]:px-3">
                  <td>
                    <span className="mono">{o.number}</span>
                    <span className="block text-xs text-muted-foreground">{format(new Date(o.createdAt), 'dd.MM.yyyy')}</span>
                  </td>
                  <td className="max-w-[420px] truncate">{o.summary}</td>
                  <td>
                    {o.status ? <StatusBadge status={o.status} /> : <span className="inline-flex h-[22px] items-center rounded-sm bg-muted px-2 text-xs font-medium whitespace-nowrap text-muted-foreground">BAF{o.bafState && ` · ${o.bafState}`}</span>}
                  </td>
                  <td className="text-right">{formatMoney(o.total)}</td>
                </tr>
              ))}
              {ordersQ.data?.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-10 text-center text-muted-foreground">
                    Замовлень ще немає
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      ) : (
        <div className={cn('grid min-h-0 flex-1 items-start gap-4', tab === 'related' ? 'grid-cols-1 phone:grid-cols-1 phone:flex-none' : 'phone:grid-cols-1 phone:flex-none grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]')}>
          {tab === 'data' && (
            <Column title={leftIsCompany ? 'Компанія' : 'Контакт'}>
              <Block
                open={leftOpen}
                onToggle={() => setLeftOpen((v) => !v)}
                collapsed={leftIsCompany ? <Collapsed name={co.name || 'Нова компанія'} phone={co.phone} company /> : <Collapsed name={`${c.first} ${c.last}`.trim() || 'Новий контакт'} phone={c.phones[0] ?? null} kinds={(['viber', 'telegram', 'whatsapp'] as const).filter((k) => contact?.points.some((p) => p.kind === k))} telegram={c.telegram} duplicate={Boolean(contact?.duplicateOf)} />}
              >
                {leftIsCompany ? (
                  <CompanyForm d={co} onChange={editCo} onEdr={edr} onCheck={(code) => checkDuplicates({ code })} clientId={company?.id ?? null} />
                ) : (
                  <ContactForm d={c} onChange={editC} onCheck={checkDuplicates} clientId={contact?.id ?? null} isNew={mode === 'new'} />
                )}
              </Block>
            </Column>
          )}
          <Column title={leftIsCompany ? 'Контакти' : 'Компанії'} count={related.length}>
            {related.map((r) => {
              const isOpen = rightOpen === r.id
              const role = roles[r.id] ?? { role: r.role, isMain: r.isMain }
              return (
                <Block
                  key={r.id}
                  open={isOpen}
                  onToggle={() => setRightOpen(isOpen ? null : r.id)}
                  collapsed={<Collapsed name={r.name} phone={r.phone} kinds={r.kinds} company={!leftIsCompany} />}
                  action={
                    <Button variant="ghost" size="icon-sm" aria-label="Відвʼязати" title="Відвʼязати" onClick={() => window.confirm(`Відвʼязати «${r.name}»? Звʼязок завершиться сьогоднішньою датою.`) && void unlink(r.id)}>
                      <Unlink />
                    </Button>
                  }
                >
                  <div className="flex flex-col gap-3">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
                      <Field label={leftIsCompany ? 'Роль у компанії' : 'Роль контакту'}>
                        <Select value={role.role} onValueChange={(v) => (setRoles((x) => ({ ...x, [r.id]: { ...role, role: v } })), setDirty(true))}>
                          <SelectTrigger className="w-full" aria-label="Роль">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {[...new Set([role.role, ...ROLES])].map((x) => (
                              <SelectItem key={x} value={x}>
                                {x.charAt(0).toUpperCase() + x.slice(1)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                      <label className="flex h-10 items-center gap-2 text-[13px]">
                        <input type="radio" checked={role.isMain} onChange={() => (setRoles((x) => ({ ...x, [r.id]: { ...role, isMain: true } })), setDirty(true))} className="accent-[var(--primary)]" />
                        основний
                      </label>
                    </div>
                    <Button variant="outline" size="sm" className="self-start" onClick={() => navigate(`/clients/${leftIsCompany ? 'contacts' : 'companies'}/${r.id}`)}>
                      <ExternalLink />
                      Відкрити {leftIsCompany ? 'контакт' : 'компанію'}
                    </Button>
                  </div>
                </Block>
              )
            })}
            {leftIsCompany && newContact && (
              <Block open={rightOpen === 'new-contact'} onToggle={() => setRightOpen(rightOpen === 'new-contact' ? null : 'new-contact')} collapsed={<Collapsed name={`${newContact.first} ${newContact.last}`.trim() || 'Новий контакт'} phone={newContact.phones[0] ?? null} />}>
                <ContactForm d={newContact} onChange={(p) => (setNewContact((x) => ({ ...x!, ...p })), setDirty(true))} onCheck={() => undefined} clientId={null} isNew />
              </Block>
            )}
            {!leftIsCompany && newCompany && (
              <Block open={rightOpen === 'new-company'} onToggle={() => setRightOpen(rightOpen === 'new-company' ? null : 'new-company')} collapsed={<Collapsed name={newCompany.name || 'Нова компанія'} phone={newCompany.phone} company />}>
                <CompanyForm d={newCompany} onChange={(p) => (setNewCompany((x) => ({ ...x!, ...p })), setDirty(true))} onEdr={async (code) => {
                  try {
                    const r = await edrLookup(code)
                    setNewCompany((x) => ({ ...x!, name: r.name, fullName: r.fullName, address: r.address, vat: r.vat }))
                    toast.success('Знайдено в ЄДР · поля заповнено')
                  } catch {
                    toast('Немає в ЄДР', { description: 'Заповніть реквізити вручну' })
                  }
                }} clientId={null} />
              </Block>
            )}
            <div className="flex items-center gap-4 px-5 py-3">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (leftIsCompany) {
                    setNewContact((x) => x ?? contactDraft(null))
                    setRightOpen('new-contact')
                  } else {
                    setNewCompany((x) => x ?? companyDraft(null))
                    setRightOpen('new-company')
                  }
                }}
              >
                <Plus />
                {leftIsCompany ? 'Новий контакт' : 'Нова компанія'}
              </Button>
              {mode !== 'new' && <LinkExisting kind={leftIsCompany ? 'contact' : 'company'} onPick={linkTo} />}
            </div>
          </Column>
        </div>
      )}

      <HistorySheet open={historyOpen} context={title} events={historyQ.data} failed={historyQ.isError} onClose={() => setHistoryOpen(false)} />
      {merge && (
        <MergeDialog
          kind={kind}
          ids={merge}
          onOpenChange={(v) => !v && setMerge(null)}
          onMerged={async (kept) => {
            setMerge(null)
            toast.dismiss('duplicate')
            await refresh()
            // the form is filled once, so the card is opened anew
            navigate(`/clients/${kind}/${kept}`, { replace: true, state: { ...location.state, merged: Date.now() } })
          }}
        />
      )}
    </>
  )
}

function Column({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="flex max-h-full min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
      <header className="card-head">
        {title}
        {count !== undefined && <span className="num inline-flex h-[18px] min-w-[22px] items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px] font-medium text-muted-foreground">{count}</span>}
      </header>
      <div className="min-h-0 flex-1 overflow-auto [&>*+*]:border-t">{children}</div>
    </section>
  )
}

/** Block with the toggle on the LEFT; collapsed = view (name, phone, messengers), expanded = edit. */
function Block({ open, onToggle, collapsed, action, children }: { open: boolean; onToggle: () => void; collapsed: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex gap-2 px-3 py-3">
      <Button variant="ghost" size="icon-sm" className="mt-1" aria-label={open ? 'Згорнути' : 'Розгорнути'} aria-expanded={open} onClick={onToggle}>
        {open ? <ChevronDown /> : <ChevronRight />}
      </Button>
      <div className="min-w-0 flex-1">{open ? children : collapsed}</div>
      {action && <div className="flex-none">{action}</div>}
    </div>
  )
}

function Collapsed({ name, phone, kinds = [], telegram, company, duplicate }: { name: string; phone: string | null; kinds?: Array<'viber' | 'telegram' | 'whatsapp'>; telegram?: string | null; company?: boolean; duplicate?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <ClientAvatar name={name} company={company} duplicate={duplicate} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-semibold">{name}</span>
        {phone && <span className="num text-xs text-muted-foreground">{formatPhone(phone)}</span>}
      </span>
      <Messengers kinds={kinds} phone={phone} telegram={telegram} />
    </div>
  )
}

/** Row: a theme field + the action column on the right (✕ / search). */
function Row({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_40px] items-end gap-2">
      {children}
      <div className="flex h-10 items-center justify-center">{action}</div>
    </div>
  )
}

/** a company: its contract or a new one; a contact: the same, and without a contract the public offer */
function ContractLink({ clientId, name, company }: { clientId: string | null; name: string; company?: boolean }) {
  const go = useNavigate()
  const q = useClientContract(NO_CONTRACTS ? null : clientId)
  const [dialog, setDialog] = useState(false)
  const c = q.data
  const known = !NO_CONTRACTS && clientId !== null && !q.isLoading
  return (
    <Row>
      <Field label="Договір">
        <button
          type="button"
          onClick={() => (c ? void go(`/clients/contracts/${c.id}`) : setDialog(true))}
          disabled={!known}
          className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-md border border-dashed border-input-soft bg-background px-3.5 text-left text-[13px] disabled:cursor-default"
        >
          <FileText className="size-4 flex-none text-muted-foreground" />
          {c ? (
            <>
              <span className="num font-medium">Договір № {c.number}</span>
              <span className="num truncate text-xs text-muted-foreground">
                {STATE_LABEL[c.state].toLowerCase()} · {PAY_LABEL[c.terms.pay.kind].toLowerCase()} · до {formatDate(c.terms.until)}
              </span>
            </>
          ) : q.isLoading ? null : (
            <>
              <span className="font-medium whitespace-nowrap">Публічна оферта</span>
              <span className="truncate text-xs text-muted-foreground">передоплата 100 %</span>
            </>
          )}
          {known && (c || !company ? <ExternalLink className="ml-auto size-4 text-muted-foreground" /> : <span className="ml-auto text-primary">Укласти договір</span>)}
        </button>
      </Field>
      {dialog && clientId && (company ? <NewContractDialog buyerId={clientId} onClose={() => setDialog(false)} /> : <OfferAcceptedDialog contactId={clientId} name={name} onClose={() => setDialog(false)} />)}
    </Row>
  )
}

function ContactForm({ d, onChange, onCheck, clientId, isNew }: { d: ContactDraft; onChange: (p: Partial<ContactDraft>) => void; onCheck: (q: { phone?: string; email?: string }) => void; clientId: string | null; isNew: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      <Row>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Прізвище">
            <Input value={d.last} onChange={(e) => onChange({ last: e.target.value })} aria-label="Прізвище" />
          </Field>
          <Field label="Імʼя">
            <Input autoFocus={isNew} value={d.first} onChange={(e) => onChange({ first: e.target.value })} aria-label="Імʼя" />
          </Field>
        </div>
      </Row>
      {d.phones.map((p, i) => (
        <Row key={`ph${i}`} action={<RemoveBtn onClick={() => onChange({ phones: d.phones.filter((_, j) => j !== i) })} />}>
          <Field label="Телефон">
            <Input className="num" inputMode="tel" value={p} onChange={(e) => onChange({ phones: d.phones.map((x, j) => (j === i ? e.target.value : x)) })} onBlur={(e) => onCheck({ phone: e.target.value })} aria-label="Телефон" placeholder="+380 …" />
          </Field>
        </Row>
      ))}
      {d.telegram !== null && (
        <Row action={<RemoveBtn onClick={() => onChange({ telegram: null })} />}>
          <Field label="Telegram">
            <Input value={d.telegram} onChange={(e) => onChange({ telegram: e.target.value })} aria-label="Telegram" placeholder="@імʼя" />
          </Field>
        </Row>
      )}
      {d.emails.map((m, i) => (
        <Row key={`em${i}`} action={<RemoveBtn onClick={() => onChange({ emails: d.emails.filter((_, j) => j !== i) })} />}>
          <Field label="Email">
            <Input type="email" value={m} onChange={(e) => onChange({ emails: d.emails.map((x, j) => (j === i ? e.target.value : x)) })} onBlur={(e) => onCheck({ email: e.target.value })} aria-label="Email" />
          </Field>
        </Row>
      ))}
      <AddField options={[['Телефон', () => onChange({ phones: [...d.phones, ''] })], ['Telegram', () => onChange({ telegram: d.telegram ?? '@' })], ['Email', () => onChange({ emails: [...d.emails, ''] })]]} />
      <ContractLink clientId={clientId} name={[d.first, d.last].filter(Boolean).join(' ')} />
      <Addresses list={d.addresses} onChange={(addresses) => onChange({ addresses })} />
    </div>
  )
}

function CompanyForm({ d, onChange, onEdr, onCheck, clientId }: { d: CompanyDraft; onChange: (p: Partial<CompanyDraft>) => void; onEdr: (code: string) => Promise<void>; onCheck?: (code: string) => void; clientId: string | null }) {
  const [busy, setBusy] = useState(false)
  const lookup = async (code: string) => {
    setBusy(true)
    try {
      await onEdr(code)
    } finally {
      setBusy(false)
    }
  }
  const bank = bankOf(d.iban)
  return (
    <div className="flex flex-col gap-3">
      <Row
        action={
          // the server has no register to look into yet
          !REAL_CLIENTS && (
            <Button variant="outline" size="icon" aria-label="Пошук у ЄДР" title="Пошук у ЄДР" disabled={busy || d.code.length < 8} onClick={() => void lookup(d.code)}>
              {busy ? <LoaderCircle className="animate-spin" /> : <Search />}
            </Button>
          )
        }
      >
        <Field label="ЄДРПОУ / ІПН">
          <Input
            className="num"
            inputMode="numeric"
            maxLength={10}
            value={d.code}
            onChange={(e) => {
              const code = e.target.value.replace(/\D/g, '')
              onChange({ code })
              // search automatically at 8 / 10 digits
              if ((code.length === 8 || code.length === 10) && code !== d.code) {
                if (!REAL_CLIENTS) void lookup(code)
                onCheck?.(code)
              }
            }}
            aria-label="ЄДРПОУ / ІПН"
          />
        </Field>
      </Row>
      <Row>
        <Field label="Назва">
          <Input value={d.name} onChange={(e) => onChange({ name: e.target.value })} aria-label="Назва" placeholder="ТОВ «…»" list="legal-forms" />
        </Field>
      </Row>
      <datalist id="legal-forms">
        {['ТОВ «»', 'ФОП ', 'ГО «»', 'АТ «»', 'ПП «»'].map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
      <Row>
        <Field label="Повна назва">
          <Input value={d.fullName} onChange={(e) => onChange({ fullName: e.target.value })} aria-label="Повна назва" />
        </Field>
      </Row>
      <Row>
        <Field label="Юридична адреса">
          <Input value={d.address} onChange={(e) => onChange({ address: e.target.value })} aria-label="Юридична адреса" />
        </Field>
      </Row>
      <Row action={d.email ? <RemoveBtn onClick={() => onChange({ email: '' })} /> : undefined}>
        <Field label="Email">
          <Input type="email" value={d.email} onChange={(e) => onChange({ email: e.target.value })} aria-label="Email" />
        </Field>
      </Row>
      <Row action={d.phone ? <RemoveBtn onClick={() => onChange({ phone: '' })} /> : undefined}>
        <Field label="Телефон">
          <Input className="num" value={d.phone} onChange={(e) => onChange({ phone: e.target.value })} aria-label="Телефон компанії" />
        </Field>
      </Row>
      <Row>
        <Field label="IBAN">
          <div className="relative">
            <Input className="mono pr-28" value={d.iban} onChange={(e) => onChange({ iban: e.target.value.toUpperCase() })} aria-label="IBAN" placeholder="UA…" />
            {bank && <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">{bank}</span>}
          </div>
        </Field>
      </Row>
      <Row>
        <Field label="Система оподаткування">
          <Select value={d.tax ?? 'unknown'} onValueChange={(v) => onChange({ tax: v === 'unknown' ? null : (v as 'single' | 'general') })}>
            <SelectTrigger className="w-full" aria-label="Система оподаткування">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="unknown">Не вказано</SelectItem>
              <SelectItem value="single">Єдиний податок</SelectItem>
              <SelectItem value="general">Загальна система</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </Row>
      <Row>
        <Field label="Податки й ЕДО">
          <div className="grid h-10 grid-cols-2 items-center rounded-md border border-input-soft px-3.5 text-[13px] phone:h-auto phone:grid-cols-1 phone:gap-2 phone:py-2.5">
            <label className="flex items-center gap-2">
              <Switch checked={d.vat} onCheckedChange={(v) => onChange({ vat: v })} aria-label="Платник ПДВ" />
              Платник ПДВ
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={d.edo} onCheckedChange={(v) => onChange({ edo: v })} aria-label="Вчасно.ЕДО" />
              Вчасно.ЕДО
            </label>
          </div>
        </Field>
      </Row>
      <ContractLink clientId={clientId} name={d.name} company />
      <Addresses list={d.addresses} onChange={(addresses) => onChange({ addresses })} />
    </div>
  )
}

function RemoveBtn({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon-sm" aria-label="Прибрати" onClick={onClick}>
      <X />
    </Button>
  )
}

function AddField({ options }: { options: Array<[string, () => void]> }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="self-start text-primary">
          <Plus />
          Поле
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {options.map(([l, f]) => (
          <DropdownMenuItem key={l} onSelect={f}>
            {l}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Delivery addresses inside the block: rows → Popover editor (service, city, point, recipient, phone, default ✓). */
function Addresses({ list, onChange }: { list: DeliveryAddress[]; onChange: (l: DeliveryAddress[]) => void }) {
  const add = () => onChange([...list, { id: crypto.randomUUID(), label: '', type: 'np', isDefault: list.length === 0 }])
  return (
    <>
      {list.map((a, i) => (
        <Row key={a.id} action={<RemoveBtn onClick={() => onChange(list.filter((x) => x.id !== a.id))} />}>
          <Field label="Адреса доставки">
            <AddressEditor
              value={a}
              onChange={(v) => onChange(list.map((x, j) => (j === i ? v : v.isDefault ? { ...x, isDefault: false } : x)))}
            />
          </Field>
        </Row>
      ))}
      <Button variant="ghost" size="sm" className="self-start text-primary" onClick={add}>
        <Plus />
        Адреса
      </Button>
    </>
  )
}

function AddressEditor({ value, onChange }: { value: DeliveryAddress; onChange: (a: DeliveryAddress) => void }) {
  const [open, setOpen] = useState(!value.label)
  const parts = useMemo(() => {
    const m = value.label.match(/^(?:НП|Нова Пошта)\s*(?:·\s*)?([^,]+),\s*(.+)$/u)
    return { city: m?.[1] ?? '', point: m?.[2] ?? (value.type !== 'np' ? value.label.replace(/^(Самовивіз|Таксі)\s*·\s*/u, '') : '') }
  }, [value.label, value.type])
  const [type, setType] = useState(value.type)
  const [city, setCity] = useState(parts.city)
  const [point, setPoint] = useState(parts.point)
  const [def, setDef] = useState(value.isDefault)
  const label = type === 'np' ? `Нова Пошта · ${city}, ${point}` : type === 'pickup' ? `Самовивіз · ${point}` : `Таксі · ${point}`
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-md border border-input-soft bg-background px-3.5 text-left text-[13px]">
          <span className="min-w-0 flex-1 truncate">{value.label || <span className="text-muted-foreground">Нова адреса — виберіть службу й відділення</span>}</span>
          {value.isDefault && <DefaultMark />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3 p-4">
        <Field label="Служба">
          <Select value={type} onValueChange={(v) => setType(v as DeliveryAddress['type'])}>
            <SelectTrigger className="w-full" aria-label="Служба">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="np">Нова Пошта</SelectItem>
              <SelectItem value="pickup">Самовивіз</SelectItem>
              <SelectItem value="taxi">Таксі</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {type === 'np' && (
          <Field label="Місто">
            <Input value={city} onChange={(e) => setCity(e.target.value)} aria-label="Місто" />
          </Field>
        )}
        <Field label={type === 'np' ? 'Відділення / поштомат' : type === 'pickup' ? 'Філія' : 'Адреса'}>
          <Input value={point} onChange={(e) => setPoint(e.target.value)} aria-label="Відділення або адреса" />
        </Field>
        <label className="flex items-center gap-2 text-[13px]">
          <Checkbox checked={def} onCheckedChange={(v) => setDef(v === true)} />
          За замовчуванням
        </label>
        <Button
          disabled={!point.trim() || (type === 'np' && !city.trim())}
          onClick={() => {
            onChange({ ...value, type, label, isDefault: def })
            setOpen(false)
          }}
        >
          <Check />
          Готово
        </Button>
      </PopoverContent>
    </Popover>
  )
}

/** «Привʼязати наявну / наявний» */
function LinkExisting({ kind, onPick }: { kind: 'contact' | 'company'; onPick: (id: string) => Promise<void> }) {
  return (
    <PickClient kind={kind === 'contact' ? 'contacts' : 'companies'} onPick={onPick}>
      <Button variant="ghost" size="sm">
        <Link2 />
        {kind === 'contact' ? 'Привʼязати наявний' : 'Привʼязати наявну'}
      </Button>
    </PickClient>
  )
}

/** Search over clients → pick; `children` is the button that opens it. */
function PickClient({ kind, exclude, onPick, children }: { kind: ClientKind; exclude?: string | null; onPick: (id: string) => void; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-2 p-3">
        <PickList kind={kind} exclude={exclude} onPick={(id) => (setOpen(false), onPick(id))} />
      </PopoverContent>
    </Popover>
  )
}

function PickList({ kind, exclude, onPick }: { kind: ClientKind; exclude?: string | null; onPick: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 200)
    return () => window.clearTimeout(t)
  }, [q])
  const res = useClientSearch(debounced)
  const all = kind === 'contacts' ? (res.data?.contacts ?? []).map((x) => ({ id: x.id, name: x.name, sub: x.phone ? formatPhone(x.phone) : '' })) : (res.data?.companies ?? []).map((x) => ({ id: x.id, name: x.name, sub: x.code ?? '' }))
  return (
    <>
      <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={kind === 'contacts' ? 'ПІБ або телефон' : 'Назва або ЄДРПОУ'} aria-label="Пошук клієнта" />
      <div className="flex max-h-64 flex-col overflow-auto">
        {all
          .filter((h) => h.id !== exclude)
          .map((h) => (
            <button key={h.id} type="button" onClick={() => onPick(h.id)} className="flex cursor-pointer items-center gap-2 rounded-md border-none bg-transparent px-2 py-1.5 text-left hover:bg-accent">
              {kind === 'companies' ? <Building2 className="size-4 text-muted-foreground" /> : null}
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[13px]">{h.name}</span>
                <span className="num truncate text-xs text-muted-foreground">{h.sub}</span>
              </span>
            </button>
          ))}
      </div>
    </>
  )
}
