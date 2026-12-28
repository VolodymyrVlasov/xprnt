import { Check, MessageSquareText, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { useNpCities, useNpWarehouses } from '@/components/order/requisites/api'
import { DateInput } from '@/components/shared/DateInput'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useCurrentUser } from '@/features/auth/authStore'
import { attempt } from '@/features/money/form'
import { Note } from '@/features/money/parts'
import { formatDayMonth, formatMoney } from '@/lib/format'
import { now } from '@/lib/clock'
import { formatPhone, normalizePhone } from '@/lib/phone'

import { useFetchPoints, useQuote, useShipment, useShipmentWrites, useStreets } from './api'
import { NumberField, SearchPick } from './fields'
import { chargedWeight, check, editScope, KIND_LABEL, merge, PAYER_LABEL, pointText, recognize, ttnText, valid } from './model'
import type { Payer, PointKind, Seat, ShipmentInput, ShipmentView } from './types'

const KINDS: PointKind[] = ['branch', 'locker', 'address']
const Head = ({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) => (
  <div className="flex h-8 items-center justify-between text-sm font-semibold">
    {children}
    {action}
  </div>
)

/** «ТТН» of an order: a new one or the existing one (Ttn-New, -Text, -Address, -Locker, -Edit) */
export function TtnDialog({ order, draft, onClose }: { order: string; draft?: ShipmentInput; onClose: () => void }) {
  const q = useShipment(order)
  // the form is opened on what the server has now, not on what the page had read before
  const ready = q.data && !q.isFetching
  const [first, setFirst] = useState<ShipmentView | null>(null)
  if (ready && !first) setFirst(q.data)
  if (first) return <TtnForm view={first} draft={draft} onClose={onClose} />
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent style={{ maxWidth: 760 }} aria-describedby="">
        <DialogHeader>
          <DialogTitle>ТТН · {order}</DialogTitle>
        </DialogHeader>
        {q.isError ? <Note tone="bad">Не вдалося завантажити дані ТТН</Note> : <Skeleton className="h-96" />}
      </DialogContent>
    </Dialog>
  )
}

function TtnForm({ view, draft, onClose }: { view: ShipmentView; draft?: ShipmentInput; onClose: () => void }) {
  const was = view.shipment
  const scope = was ? editScope(was.state) : 'all'
  const admin = useCurrentUser().role.role === 'admin'
  const writes = useShipmentWrites(view.orderNumber)
  const [f, setF] = useState<ShipmentInput>(was ?? draft ?? view.draft)
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<ShipmentInput>) => setF((x) => ({ ...x, ...p }))
  const setSeat = (i: number, p: Partial<Seat>) => setF((x) => ({ ...x, seats: x.seats.map((s, k) => (k === i ? { ...s, ...p } : s)) }))

  const cities = (useNpCities().data ?? []).map((c) => c.name)
  const points = useNpWarehouses(f.city || null)
  const senderPoints = useNpWarehouses(f.senderCity || null)
  const streets = useStreets(f.city, f.kind === 'address')
  const fetchPoints = useFetchPoints()

  const errors = check(f)
  const miss = (k: string) => errors.missing.has(k)
  const all = scope === 'all'
  const none = scope === 'none'
  const today = now().toLocaleDateString('sv-SE')
  const past = !was && Boolean(f.date) && f.date < today
  const ok = valid(errors) && !past
  const quote = useQuote(ok && !none ? { city: f.city, kind: f.kind, seats: f.seats, declared: f.declared, date: f.date } : null)
  const price = none ? was : ok ? quote.data : undefined
  const changed = !was || JSON.stringify({ ...was, ...f }) !== JSON.stringify(was)

  const read = async () => {
    setBusy(true)
    await attempt('Не розпізнано')(
      (async () => {
        const r = recognize(text!, cities)
        return merge(f, r, await fetchPoints(r.city ?? f.city))
      })(),
      (next) => {
        setF(next)
        setText(null)
      },
    )
    setBusy(false)
  }
  const submit = async () => {
    setBusy(true)
    await attempt(was ? 'ТТН не змінено' : 'ТТН не створено')(was ? writes.update(f) : writes.create(f), (v) => {
      toast.success(was ? 'ТТН змінено' : `ТТН ${ttnText(v.shipment!.ttn)} створено`)
      onClose()
    })
    setBusy(false)
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-48px)] gap-3.5 overflow-y-auto [&_input:disabled]:bg-background" style={{ maxWidth: 760 }} aria-describedby="">
        <DialogHeader>
          <DialogTitle className="num">{was ? `ТТН ${ttnText(was.ttn)}` : `Нова ТТН · ${view.orderNumber}`}</DialogTitle>
        </DialogHeader>
        {view.blocked ? (
          <Note tone="bad">
            {view.blocked}
            {admin && view.blocked.includes('не підключено') && (
              <Button asChild variant="outline" size="sm">
                <Link to="/system/settings/delivery" onClick={onClose}>
                  Підключити
                </Link>
              </Button>
            )}
          </Note>
        ) : (
          view.unpaid && !was && <Note tone="warn">Замовлення не оплачено</Note>
        )}
        {text !== null && (
          <>
            <Field label="Текст від клієнта">
              <textarea
                autoFocus
                aria-label="Текст від клієнта"
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="h-[84px] w-full resize-none rounded-md border border-input-soft bg-background px-3.5 py-2.5 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
            </Field>
            <div className="-mt-1.5 flex gap-2">
              <Button variant="secondary" size="sm" disabled={busy || !text.trim()} onClick={() => void read()}>
                <RefreshCw />
                Розпізнати
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setText(null)}>
                Закрити
              </Button>
            </div>
          </>
        )}

        <Head
          action={
            all && text === null ? (
              <Button variant="ghost" size="sm" onClick={() => setText('')}>
                <MessageSquareText />
                Розпізнати з тексту
              </Button>
            ) : null
          }
        >
          Отримувач
        </Head>
        <div className="grid grid-cols-2 gap-3">
          <Field label="ПІБ">
            <Input aria-label="ПІБ" aria-invalid={miss('recipient') || undefined} disabled={none} value={f.recipient} onChange={(e) => set({ recipient: e.target.value })} />
          </Field>
          <Field label="Телефон" error={errors.phone}>
            <Input className="num" aria-label="Телефон" aria-invalid={miss('phone') || Boolean(errors.phone) || undefined} disabled={none} value={formatPhone(f.phone)} onChange={(e) => set({ phone: e.target.value })} onBlur={() => set({ phone: normalizePhone(f.phone) })} />
          </Field>
        </div>
        <Segmented
          ariaLabel="Куди"
          value={f.kind}
          onChange={(kind) => !none && kind !== f.kind && set({ kind, point: '' })}
          className="w-full [&>button]:flex-1 [&>button]:justify-center"
          options={KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
        />
        <div className={f.kind === 'address' ? 'grid grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_100px_100px] gap-3' : 'grid grid-cols-2 gap-3'}>
          <SearchPick label="Місто" value={f.city} options={cities} disabled={none} invalid={miss('city')} onPick={(city) => city !== f.city && set({ city, point: '', street: '', house: '', flat: '' })} />
          {f.kind === 'address' ? (
            <>
              <SearchPick label="Вулиця" value={f.street} options={(streets.data ?? []).map((s) => s.name)} loading={streets.isFetching} disabled={none || !f.city} invalid={miss('street')} onPick={(street) => set({ street })} />
              <Field label="Будинок">
                <Input className="num" aria-label="Будинок" aria-invalid={miss('house') || undefined} disabled={none} value={f.house} onChange={(e) => set({ house: e.target.value })} />
              </Field>
              <Field label="Квартира">
                <Input className="num" aria-label="Квартира" disabled={none} value={f.flat} onChange={(e) => set({ flat: e.target.value })} />
              </Field>
            </>
          ) : (
            <SearchPick label={KIND_LABEL[f.kind]} value={f.point} text={pointText} options={(points.data ?? []).map((p) => p.name).filter((p) => p.startsWith(KIND_LABEL[f.kind]))} loading={points.isFetching} disabled={none || !f.city} invalid={miss('point')} onPick={(point) => set({ point })} />
          )}
        </div>

        <Head
          action={
            all && (
              <Button variant="ghost" size="sm" onClick={() => set({ seats: [...f.seats, { ...f.seats[f.seats.length - 1] }] })}>
                <Plus />
                Місце
              </Button>
            )
          }
        >
          Місця
        </Head>
        {f.seats.map((s, i) => (
          <div key={i} className={f.seats.length > 1 ? 'grid grid-cols-[20px_repeat(4,minmax(0,1fr))_40px] gap-3' : 'grid grid-cols-4 gap-3'}>
            {f.seats.length > 1 && <span className="num pt-2 text-[13px] leading-10 text-muted-foreground">{i + 1}</span>}
            <NumberField label="Вага" unit="кг" value={s.weight} disabled={!all} invalid={miss(`${i}.weight`)} error={errors.seats[i].weight} onChange={(weight) => setSeat(i, { weight })} />
            <NumberField label="Довжина" unit="см" value={s.length} disabled={!all} invalid={miss(`${i}.length`)} error={errors.seats[i].length} onChange={(length) => setSeat(i, { length })} />
            <NumberField label="Ширина" unit="см" value={s.width} disabled={!all} invalid={miss(`${i}.width`)} error={errors.seats[i].width} onChange={(width) => setSeat(i, { width })} />
            <NumberField label="Висота" unit="см" value={s.height} disabled={!all} invalid={miss(`${i}.height`)} error={errors.seats[i].height} onChange={(height) => setSeat(i, { height })} />
            {f.seats.length > 1 && all && (
              <Button variant="ghost" size="icon" className="mt-2 size-10" aria-label={`Прибрати місце ${i + 1}`} title="Прибрати місце" onClick={() => set({ seats: f.seats.filter((_, k) => k !== i) })}>
                <Trash2 />
              </Button>
            )}
          </div>
        ))}

        <Head>Відправлення</Head>
        <div className="grid grid-cols-3 gap-3">
          <NumberField label="Оголошена вартість" unit="₴" value={f.declared} disabled={!all} invalid={miss('declared')} error={errors.declared} onChange={(declared) => set({ declared })} />
          <Field label="Доставку платить">
            <Select value={f.payer} disabled={none} onValueChange={(v) => set({ payer: v as Payer })}>
              <SelectTrigger className="w-full" aria-label="Доставку платить">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['recipient', 'sender'] as const).map((p) => (
                  <SelectItem key={p} value={p}>
                    {PAYER_LABEL[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Опис">
            <Input aria-label="Опис" aria-invalid={miss('description') || undefined} disabled={!all} value={f.description} onChange={(e) => set({ description: e.target.value })} />
          </Field>
          <Field label="Відправник">
            <Input aria-label="Відправник" disabled value={view.companyName} />
          </Field>
          <SearchPick
            label="Відділення відправки"
            value={f.senderPoint}
            text={(p) => (p ? `${f.senderCity}, ${pointText(p)}` : '')}
            options={(senderPoints.data ?? []).map((p) => p.name).filter((p) => p.startsWith(KIND_LABEL.branch))}
            disabled={!all || !f.senderCity}
            invalid={miss('senderPoint')}
            onPick={(senderPoint) => set({ senderPoint })}
          />
          <Field label="Дата відправки" error={past && 'Дата вже минула'}>
            <DateInput ariaLabel="Дата відправки" className="h-10" disabled={!all} invalid={miss('date') || past} value={f.date || null} onChange={(d) => set({ date: d ?? '' })} />
          </Field>
        </div>

        <DialogFooter className="items-center">
          <span className="num mr-auto text-sm" aria-live="polite">
            <span className="text-muted-foreground">Розрахункова вага </span>
            {String(chargedWeight(f.seats)).replace('.', ',')} кг
            <span className="text-muted-foreground"> · Доставка </span>
            {price ? `≈ ${formatMoney(price.cost, 0)} · ${formatDayMonth(price.eta)}` : '—'}
          </span>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {none ? 'Закрити' : 'Скасувати'}
          </Button>
          {!none && (
            <Button disabled={busy || !ok || !changed || Boolean(view.blocked)} aria-busy={busy || undefined} onClick={() => void submit()}>
              {was ? <Check /> : <Plus />}
              {was ? 'Зберегти' : 'Створити ТТН'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
