/** Step 3 for each list: columns, filters and the card of the chosen row. */
import { Plus } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'

import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { parseNum, showNum } from '@/features/constructor/editor/panels/num'
import { MenuField } from '@/features/constructor/view/controls'
import { PlainSelect } from '@/features/import/PlainSelect'
import type { Column } from '@/features/money/parts'
import type { Unit } from '@/features/nomenclature/types'
import { formatInt, formatMoney, plural } from '@/lib/format'
import { formatPhone } from '@/lib/phone'

import { CheckCard, type CheckRow, DetailCard, Two } from './CheckCard'
import { type Checked, type CheckedClient, type CheckedItem, type CheckedOrder, type ClientDraft, converted, type How, HOW_LABEL, type ItemDraft, type Make, MAKE_LABEL, type OrderDraft, partsOf, phonesFrom, phoneText, type Picks, unitFor } from './model'
import { NewGroupDialog } from './NewGroupDialog'
import type { BafIndex } from './types'
import { sheetOf } from './values'

interface Props<D> {
  checked: Checked
  ix: BafIndex
  picks: Picks
  onPick: (keys: string[], on: boolean) => void
  /** changes the drafts with these keys; returns how to undo it */
  onChange: (keys: string[], f: (d: D) => D) => () => void
}
type Row<C> = C & CheckRow
const rowsOf = <C extends { d: { key: string } }>(xs: C[]) => xs.map((x) => ({ ...x, key: x.d.key })) as Row<C>[]
/** the first row that needs a look is open */
const useOpen = (rows: CheckRow[]) => {
  const [open, setOpen] = useState(() => (rows.find((r) => r.state === 'check' || r.state === 'double' || r.state === 'error') ?? rows[0])?.key ?? null)
  const next = () => {
    const at = rows.findIndex((r) => r.key === open)
    const r = [...rows.slice(at + 1), ...rows.slice(0, at)].find((x) => x.state === 'check' || x.state === 'double')
    if (r) setOpen(r.key)
  }
  return { open, setOpen, next }
}
const ALL = { id: 'all', label: 'Усі', test: () => true }
const doubtful = { id: 'check', label: 'Перевірити', test: (r: CheckRow) => r.state === 'check' }
const wrong = { id: 'error', label: 'Помилки', test: (r: CheckRow) => r.state === 'error' }
const written = (rows: CheckRow[], forms: [string, string, string]) => `${formatInt(rows.length)} ${plural(rows.length, forms)} · буде записано ${formatInt(rows.filter((r) => r.on).length)}`
const Dash = () => <span className="text-muted-foreground">—</span>

function Text({ label, value, invalid, className, onChange }: { label: string; value: string; invalid?: boolean; className?: string; onChange: (v: string) => void }) {
  return (
    <Field label={label} className={className}>
      <Input aria-label={label} aria-invalid={invalid || undefined} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}
/** read when the field is left: «+380…» and «320 × 450» are not rewritten under the fingers */
function Late({ label, value, invalid, onChange }: { label: string; value: string; invalid?: boolean; onChange: (v: string) => void }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <Field label={label}>
      <Input
        aria-label={label}
        aria-invalid={invalid || undefined}
        className="num"
        value={text ?? value}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={() => {
          if (text !== null && text !== value) onChange(text)
          setText(null)
        }}
      />
    </Field>
  )
}
const FORM = 'grid grid-cols-4 phone:grid-cols-2 gap-x-3 gap-y-3 p-4'

// ---------------------------------------------------------------- clients

const MAKES: Make[] = ['contact', 'company', 'both', 'skip']
const makeOptions = (c: CheckedClient) => (c.d.natural === 'supplier' ? (['supplier', 'skip'] as Make[]) : c.match ? (['merge', ...MAKES] as Make[]) : MAKES).map((value) => ({ value, label: MAKE_LABEL[value] }))

export function ClientsCheck({ checked, picks, onPick, onChange }: Props<ClientDraft>) {
  const rows = rowsOf(checked.clients)
  const { open, setOpen, next } = useOpen(rows)
  const cur = rows.find((r) => r.key === open)
  const cols: Column<Row<CheckedClient>, string>[] = [
    { id: 'baf', label: 'У BAF', cell: ({ d }) => <Two title={d.title} sub={[d.code, d.contact.phones[0] ? formatPhone(d.contact.phones[0]) : d.company.code].filter(Boolean).join(' · ')} /> },
    { id: 'make', label: 'Що створити', width: 210, cell: (r) => <PlainSelect label={`${r.d.title}: що створити`} value={r.make} options={makeOptions(r)} onChange={(v) => onChange([r.key], (d) => ({ ...d, make: v as Make }))} /> },
    { id: 'contact', label: 'Контакт', width: 180, cell: (r) => partsOf(r).contact || <Dash /> },
    { id: 'company', label: 'Компанія', width: 210, cell: (r) => partsOf(r).company || <Dash /> },
  ]
  const edit = (f: (d: ClientDraft) => ClientDraft) => cur && onChange([cur.key], f)
  const contact = (p: Partial<ClientDraft['contact']>) => edit((d) => ({ ...d, contact: { ...d.contact, ...p } }))
  const company = (p: Partial<ClientDraft['company']>) => edit((d) => ({ ...d, company: { ...d.company, ...p } }))
  return (
    <>
      <CheckCard
        label="Клієнти з BAF"
        rows={rows}
        cols={cols}
        picks={picks}
        filters={[ALL, doubtful, { id: 'double', label: 'Дублі', test: (r) => r.match !== null }, wrong]}
        bulk={{ label: 'Для вибраних', options: MAKES.map((value) => ({ value, label: MAKE_LABEL[value] })), apply: (keys, v) => onChange(keys, (d) => (d.natural === 'supplier' && v !== 'skip' ? d : { ...d, make: v as Make })) }}
        selected={open}
        foot={written(rows, ['клієнт', 'клієнти', 'клієнтів'])}
        onSelect={setOpen}
        onPick={onPick}
      />
      {cur && (
        <DetailCard
          title={cur.d.title}
          verdict={cur}
          raw={cur.d.raw}
          onChecked={() => {
            edit((d) => ({ ...d, checked: true }))
            next()
          }}
        >
          {cur.make !== 'skip' && (
            <div className={FORM}>
              {(cur.make === 'contact' || cur.make === 'both' || (cur.make === 'merge' && cur.match?.by === 'contact')) && (
                <>
                  <Text label="Прізвище" value={cur.d.contact.last} onChange={(last) => contact({ last })} />
                  <Text label="Імʼя" value={cur.d.contact.first} onChange={(first) => contact({ first })} />
                  <Late label="Телефон" value={phoneText(cur.d.contact.phones)} invalid={cur.reason?.includes('елефон')} onChange={(v) => contact({ phones: phonesFrom(v) })} />
                  <Late label="Email" value={cur.d.contact.email} onChange={(v) => contact({ email: v.trim().toLowerCase() })} />
                </>
              )}
              {(cur.make === 'company' || cur.make === 'both' || cur.make === 'supplier' || (cur.make === 'merge' && cur.d.natural !== 'contact')) && (
                <>
                  <Text label={cur.make === 'supplier' ? 'Постачальник' : 'Компанія'} className="col-span-2" value={cur.d.company.name} onChange={(name) => company({ name })} />
                  {cur.make !== 'supplier' && (
                    <>
                      <Late label="ЄДРПОУ / ІПН" value={cur.d.company.code} onChange={(v) => company({ code: v.replace(/\D/g, '') })} />
                      <Late label="IBAN" value={cur.d.company.iban} onChange={(v) => company({ iban: v.replace(/\s/g, '').toUpperCase() })} />
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </DetailCard>
      )}
    </>
  )
}

// ---------------------------------------------------------------- nomenclature

const SKIP = 'skip'
const NEW_GROUP = 'new-group'
const COST_OF: Record<Unit, string> = { sheet: 'Собівартість аркуша', m2: 'Собівартість м²', mp: 'Собівартість м.п.', pcs: 'Собівартість штуки', op: 'Собівартість операції' }
/** the number of «Вкажіть…» and of the changed field */
const num = (v: string) => {
  const n = parseNum(v.replace(/[^\d,.\s-]/g, ''))
  return n === null || n < 0 ? null : n
}

export function ItemsCheck({ checked, ix, picks, onPick, onChange, onNewGroup }: Props<ItemDraft> & { onNewGroup: (keys: string[], groupName: string, groupId: string) => Promise<void> }) {
  // the rows a new group is being made for
  const [asked, setAsked] = useState<string[] | null>(null)
  const rows = rowsOf(checked.items)
  const { open, setOpen, next } = useOpen(rows)
  const cur = rows.find((r) => r.key === open)
  const options = [{ value: NEW_GROUP, label: '+ Нова група' }, ...ix.groups.map((g) => ({ value: g.id, label: g.name })).sort((a, b) => a.label.localeCompare(b.label, 'uk')), { value: SKIP, label: 'Не імпортувати' }]
  const first = asked && rows.find((r) => r.key === asked[0])?.d
  const toGroup = (v: string | null) => (d: ItemDraft) => (v === SKIP ? { ...d, skip: true } : { ...d, skip: false, groupId: v, guessed: false })
  const cols: Column<Row<CheckedItem>, string>[] = [
    { id: 'baf', label: 'У BAF', cell: ({ d }) => <Two title={d.title} sub={[d.code, d.unit].filter(Boolean).join(' · ')} /> },
    { id: 'group', label: 'Група', width: 220, cell: (r) => <PlainSelect label={`${r.d.title}: група`} value={r.d.skip ? SKIP : r.d.groupId} options={options} none={r.known ? 'Як у системі' : 'Вибрати групу'} invalid={Boolean(r.reason?.startsWith('Виберіть групу'))} onChange={(v) => (v === NEW_GROUP ? setAsked([r.key]) : onChange([r.key], toGroup(v)))} /> },
    { id: 'supplier', label: 'Постачальник', width: 150, cell: ({ d }) => (d.skip ? null : d.supplier) || <Dash /> },
    { id: 'cost', label: 'Собівартість', width: 120, right: true, cell: ({ d }) => (d.skip || d.bafCost === null ? <Dash /> : formatMoney(d.bafCost)) },
    { id: 'stock', label: 'Залишок', width: 110, right: true, cell: ({ d }) => (d.skip ? <Dash /> : `${showNum(d.bafStock)} ${d.unit}`) },
  ]
  const edit = (p: Partial<ItemDraft>) => cur && onChange([cur.key], (d) => ({ ...d, ...p }))
  const d = cur?.d
  const own = d && converted({ ...d, cost: null, stock: null }, cur.unit)
  const roll = d?.carrier === 'roll'
  return (
    <>
      <CheckCard
        label="Номенклатура з BAF"
        rows={rows}
        cols={cols}
        picks={picks}
        filters={[ALL, doubtful, { id: 'nogroup', label: 'Без групи', test: (r) => !r.d.skip && !r.d.groupId && !r.known }, { id: 'services', label: 'Послуги', test: (r) => r.d.service }, wrong]}
        bulk={{ label: 'Група для вибраних', options, apply: (keys, v) => onChange(keys, toGroup(v)), ask: { value: NEW_GROUP, run: setAsked } }}
        selected={open}
        foot={written(rows, ['позиція', 'позиції', 'позицій'])}
        onSelect={setOpen}
        onPick={onPick}
      />
      {cur && d && own && (
        <DetailCard
          title={d.title}
          verdict={cur}
          raw={d.raw}
          onChecked={() => {
            edit({ checked: true })
            next()
          }}
        >
          {!d.skip && !d.groupId && !cur.known && (
            <div className="px-4 pt-4">
              <Button variant="outline" onClick={() => setAsked([cur.key])}>
                <Plus />
                <span className="truncate">{d.groupName ? `Створити групу «${d.groupName}»` : 'Нова група'}</span>
              </Button>
            </div>
          )}
          {!d.skip && (
            <div className={FORM}>
              <Text label="Назва" className="col-span-2" value={d.name} invalid={!d.name} onChange={(name) => edit({ name })} />
              <Text label="Коротка назва" value={d.shortName} onChange={(shortName) => edit({ shortName })} />
              <Text label="Артикул" value={d.article} onChange={(article) => edit({ article })} />
              <MenuField
                label="Носій"
                value={roll ? 'roll' : d.w || cur.unit === 'sheet' ? 'sheet' : 'piece'}
                groups={[{ items: [{ value: 'sheet', label: 'Аркуш' }, { value: 'roll', label: 'Рулон' }, ...(cur.unit === 'sheet' ? [] : [{ value: 'piece', label: 'Штука' }])] }]}
                onChange={(v) => edit(v === 'roll' ? { carrier: 'roll', cost: null, stock: null } : { carrier: 'sheet', cost: null, stock: null, ...(v === 'piece' ? { w: 0, h: 0 } : { w: d.w || 320, h: d.h || 450 }) })}
              />
              {roll ? (
                <Late label="Ширина рулону, мм" value={d.rollWidth ? showNum(d.rollWidth) : ''} invalid={!d.rollWidth} onChange={(v) => edit({ rollWidth: Math.round(num(v) ?? 0), cost: null, stock: null })} />
              ) : (
                (cur.unit === 'sheet' || d.w > 0) && <Late label="Розмір, мм" value={d.w ? `${d.w} × ${d.h}` : ''} invalid={!d.w} onChange={(v) => edit(((s) => (s ? { w: s[0], h: s[1] } : {}))(sheetOf(v)))} />
              )}
              {d.pack && <Late label={roll ? 'Метрів у рулоні' : cur.unit === 'sheet' ? 'Аркушів у пачці' : 'Штук у пачці'} value={d.per ? showNum(d.per) : ''} invalid={!d.per} onChange={(v) => edit({ per: num(v) || null, cost: null, stock: null })} />}
              <Late label={`${COST_OF[cur.unit ?? 'pcs']}, ₴`} value={own.cost === null && d.cost === null ? '' : showNum(cur.cost)} onChange={(v) => edit({ cost: num(v) })} />
              <Late label={roll ? 'Залишок, м.п.' : cur.unit === 'sheet' ? 'Залишок, арк' : 'Залишок, шт'} value={showNum(cur.stock)} onChange={(v) => edit({ stock: num(v) })} />
              <Text label="Опис" className="col-span-2" value={d.description} invalid={d.description.length > 500} onChange={(description) => edit({ description })} />
            </div>
          )}
        </DetailCard>
      )}
      {asked && first && <NewGroupDialog name={first.groupName} unit={unitFor(first)} onCreated={(id) => onNewGroup(asked, first.groupName, id)} onClose={() => setAsked(null)} />}
    </>
  )
}

// ---------------------------------------------------------------- orders

const HOWS: How[] = ['open', 'history', 'skip']
const howOptions = HOWS.map((value) => ({ value, label: HOW_LABEL[value] }))

export function OrdersCheck({ checked, ix, picks, onPick, onChange }: Props<OrderDraft>) {
  const rows = rowsOf(checked.orders)
  const { open, setOpen, next } = useOpen(rows)
  const cur = rows.find((r) => r.key === open)
  const money = (n: number | null) => (n === null ? <Dash /> : formatMoney(n))
  // the same unknown client stands in other orders too
  const setClient = (r: Row<CheckedOrder>, client: OrderDraft['client']) => {
    const same = rows.filter((x) => x.key === r.key || (!x.ref && x.d.clientCode === r.d.clientCode && x.d.clientName === r.d.clientName))
    onChange(same.map((x) => x.key), (d) => ({ ...d, client }))
  }
  const cols: Column<Row<CheckedOrder>, string>[] = [
    { id: 'baf', label: 'У BAF', width: 130, cell: ({ d }) => <Two title={d.number} sub={d.date ? day(d.date) : '—'} /> },
    { id: 'client', label: 'Клієнт', cell: (r) => (r.d.client || (!r.ref && r.how !== 'skip') ? <ClientPicker r={r} clients={checked.clients} ix={ix} onChange={(c) => setClient(r, c)} /> : (r.clientName ?? (r.d.clientName || <Dash />))) },
    { id: 'total', label: 'Сума', width: 120, right: true, cell: ({ d }) => money(d.total) },
    { id: 'paid', label: 'Оплачено', width: 120, right: true, cell: ({ d }) => money(d.paid) },
    { id: 'state', label: 'Стан у BAF', width: 130, cell: ({ d }) => d.state || <Dash /> },
    { id: 'how', label: 'Як імпортувати', width: 196, cell: (r) => <PlainSelect label={`${r.d.number}: як імпортувати`} value={r.how} options={howOptions} onChange={(v) => onChange([r.key], (d) => ({ ...d, how: v as How }))} /> },
  ]
  return (
    <>
      <CheckCard
        label="Замовлення з BAF"
        rows={rows}
        cols={cols}
        picks={picks}
        filters={[ALL, { id: 'open', label: 'Незавершені', test: (r) => r.how === 'open' }, doubtful, wrong]}
        bulk={{ label: 'Для вибраних', options: howOptions, apply: (keys, v) => onChange(keys, (d) => ({ ...d, how: v as How })) }}
        selected={open}
        foot={written(rows, ['замовлення', 'замовлення', 'замовлень'])}
        onSelect={setOpen}
        onPick={onPick}
      />
      {cur && (
        <DetailCard
          title={cur.d.number}
          verdict={cur}
          onChecked={() => {
            onChange([cur.key], (d) => ({ ...d, checked: true }))
            next()
          }}
        >
          {cur.d.lines.length > 0 && <LinesTable lines={cur.d.lines} />}
        </DetailCard>
      )}
    </>
  )
}
const day = (date: string) => date.slice(0, 10).split('-').reverse().join('.')

function ClientPicker({ r, clients, ix, onChange }: { r: CheckedOrder; clients: CheckedClient[]; ix: BafIndex; onChange: (c: OrderDraft['client']) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const need = q.trim().toLowerCase()
  const all = open ? [...clients.filter((c) => c.on && c.make !== 'supplier').map((c) => ({ id: c.d.key, name: c.d.title, ref: { row: c.d.key } as NonNullable<OrderDraft['client']> })), ...ix.contacts.map((c) => ({ id: c.id, name: c.name, ref: { contactId: c.id } })), ...ix.companies.map((c) => ({ id: c.id, name: c.name, ref: { companyId: c.id } }))] : []
  const hits = all.filter((c) => c.name.toLowerCase().includes(need)).slice(0, 8)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger onClick={(e) => e.stopPropagation()} className={`max-w-full cursor-pointer truncate border-none bg-transparent p-0 text-left underline-offset-2 hover:underline ${r.ref ? '' : 'text-destructive'}`}>
        {r.ref ? r.clientName : (r.reason ?? 'Клієнта не знайдено')}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0" onClick={(e) => e.stopPropagation()}>
        <Command shouldFilter={false}>
          <CommandInput value={q} onValueChange={setQ} placeholder={r.d.clientName || 'Клієнт'} />
          <CommandList>
            <CommandEmpty>Не знайдено</CommandEmpty>
            {hits.map((c) => (
              <CommandItem
                key={c.id}
                value={c.id}
                onSelect={() => {
                  onChange(c.ref)
                  setOpen(false)
                }}
              >
                <span className="truncate">{c.name}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

/** items of an old order, as text */
export function LinesTable({ lines, prices = true }: { lines: CheckedOrder['d']['lines']; prices?: boolean }) {
  return (
    <table className="tbl num w-full table-fixed border-collapse text-sm">
      <colgroup>
        <col />
        <col style={{ width: 150 }} />
        {prices && <col style={{ width: 150 }} />}
        {prices && <col style={{ width: 170 }} />}
      </colgroup>
      <thead>
        <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:h-10 [&>th]:border-b [&>th]:bg-card [&>th]:px-3 [&>th]:text-right [&>th]:text-[13px] [&>th]:font-medium [&>th]:text-muted-foreground [&>th:first-child]:text-left">
          <th>Виріб</th>
          <th>Кількість</th>
          {prices && <th>Ціна</th>}
          {prices && <th>Сума</th>}
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => (
          <tr key={i} className="h-12 [&>td]:border-b [&>td]:px-3 [&>td]:text-right [&>td:first-child]:text-left">
            <td className="truncate" title={l.name}>
              {l.name}
            </td>
            <td>
              {showNum(l.qty)} {l.unit}
            </td>
            {prices && <td>{formatMoney(l.price)}</td>}
            {prices && <td>{formatMoney(l.sum)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
