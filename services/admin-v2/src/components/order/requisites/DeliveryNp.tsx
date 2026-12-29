import { Banknote, Check, CircleAlert, Copy, MapPin, Package, PencilLine, Phone, Plus, RefreshCw, Sparkles, Truck, UserRound, Wallet } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { attempt } from '@/features/money/form'
import { Note } from '@/features/money/parts'
import { useQuote, useRecognize, useShipment, useShipmentDialog, useShipmentWrites } from '@/features/shipments/api'
import { check, fromPoint, KIND_LABEL, PAYER_LABEL, placeOf, pointText, ttnText, valid } from '@/features/shipments/model'
import type { Seat, ShipmentInput, ShipmentState } from '@/features/shipments/types'
import { formatDate, formatDateTime, formatMoney, plural } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { cn } from '@/lib/utils'

import { Avatar, IcoTile, Line, SecHead, Stages } from './parts'

const dec = (n: number) => String(n).replace('.', ',')
const seatText = (s: Seat) => `${dec(s.weight)} кг · ${[s.length, s.width, s.height].map(dec).join(' × ')} см`

/** how far the tracking strip is filled */
const STAGE: Record<ShipmentState, number> = { created: 1, sent: 2, transit: 3, arrived: 4, courier: 4, refused: 4, received: 5 }

/** ТТН created (Order-Detail-Delivery): number with copy, tracking, address and recipient — read only. */
export function NpTtnView({ order, ttn, stage, staff, place }: { order: string; ttn: string; stage: number; staff: boolean; place: string }) {
  const s = useShipment(staff ? order : null).data?.shipment
  return (
    <>
      <div className="flex flex-col gap-2">
        <span className="text-xs leading-4 text-muted-foreground">ТТН Нової Пошти</span>
        <span className="flex items-center gap-2">
          <span className="mono text-[26px] leading-8 font-semibold tracking-wide">{ttnText(ttn)}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Копіювати ТТН"
            onClick={() => {
              void navigator.clipboard?.writeText(ttn)
              toast('Скопійовано', { id: 'copied', description: ttn })
            }}
          >
            <Copy />
          </Button>
        </span>
        <Stages done={s ? STAGE[s.state] : stage} steps={[{ label: 'Створено' }, { label: 'Відправлено' }, { label: 'У дорозі' }, { label: 'Прибуло' }, { label: 'Отримано' }]} />
        {s?.track && (
          <span className={cn('num text-xs leading-4 text-muted-foreground', s.state === 'refused' && 'text-destructive')}>
            {s.track.text} · {formatDateTime(s.track.at)}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <SecHead icon={<MapPin />}>Адреса</SecHead>
        {s ? (
          <>
            <span className="text-[13px] font-medium">
              {s.city}, {placeOf(s)}
            </span>
            {s.seats.map((x, i) => (
              <Line key={i} icon={<Package />}>
                {s.seats.length > 1 ? `Місце ${i + 1} · ` : '1 місце · '}
                {seatText(x)}
              </Line>
            ))}
            <Line icon={<Truck />}>
              Відправка {formatDate(`${s.date}T00:00:00`)} · {s.senderCity}, {fromPoint(s.senderPoint)}
            </Line>
          </>
        ) : (
          <span className="text-[13px] font-medium">{place}</span>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <SecHead icon={<UserRound />}>Отримувач</SecHead>
        {s && (
          <>
            <span className="flex items-center gap-2 text-[13px]">
              <Avatar name={s.recipient} />
              {s.recipient}
            </span>
            {s.phone && (
              <Line icon={<Phone />} copy={s.phone}>
                <span className="num">{formatPhone(s.phone)}</span>
              </Line>
            )}
            <Line icon={<Wallet />}>
              Оплата доставки — {PAYER_LABEL[s.payer].toLowerCase()} · ≈ {formatMoney(s.cost, 0)}
            </Line>
            <Line icon={<Banknote />}>Оголошена вартість {formatMoney(s.declared, 0)}</Line>
          </>
        )}
      </div>
    </>
  )
}

/** Nova Poshta is off (Mod-Order-Np): the parcel is made in its cabinet, here only the number */
export function NpNumber({ order, ttn, staff, place, onRequisites }: { order: string; ttn: string | null; staff: boolean; place: string; onRequisites?: () => void }) {
  const writes = useShipmentWrites(order)
  const [text, setText] = useState(ttn ?? '')
  const [busy, setBusy] = useState(false)
  const wrong = text.length > 0 && text.length !== 14
  const save = async () => {
    setBusy(true)
    await attempt('Номер не збережено')(writes.setNumber(text), () => toast.success(`ТТН ${ttnText(text)} збережено`))
    setBusy(false)
  }
  return (
    <>
      <div className="flex flex-col gap-3">
        <SecHead icon={<Truck />}>ТТН</SecHead>
        <Field label="Номер ТТН" error={wrong && '14 цифр'}>
          <Input className="num" inputMode="numeric" aria-label="Номер ТТН" aria-invalid={wrong || undefined} disabled={!staff} maxLength={20} value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 14))} />
        </Field>
        <Button className="self-start" disabled={!staff || busy || text.length !== 14 || text === ttn} aria-busy={busy || undefined} onClick={() => void save()}>
          <Check />
          Зберегти
        </Button>
      </div>
      <div className="flex flex-col gap-1.5">
        <SecHead icon={<MapPin />}>Адреса</SecHead>
        <span className="flex items-center gap-1 text-[13px] font-medium">
          {place || 'Не вказано'}
          {onRequisites && (
            <Button variant="ghost" size="icon-sm" aria-label="Змінити місто й відділення замовлення" title="Змінити місто й відділення замовлення" onClick={onRequisites}>
              <PencilLine />
            </Button>
          )}
        </span>
      </div>
    </>
  )
}

/**
 * ТТН not created yet (Order-Detail-Delivery-New): the data of the order, a pasted text changes them.
 * «Створити ТТН» works when everything is filled; the rest is done in the window.
 */
export function NpTtnNew({ order, staff, onRequisites }: { order: string; staff: boolean; onRequisites?: () => void }) {
  const view = useShipment(staff ? order : null).data
  const writes = useShipmentWrites(order)
  const open = useShipmentDialog((s) => s.open)
  const recognize = useRecognize()
  const [text, setText] = useState('')
  const [read, setRead] = useState<ShipmentInput | null>(null)
  const [busy, setBusy] = useState(false)
  const f = read ?? view?.draft
  const errors = f && check(f)
  const ok = Boolean(errors && valid(errors))
  const quote = useQuote(f && ok && !view?.blocked ? { city: f.city, kind: f.kind, seats: f.seats, declared: f.declared, date: f.date } : null).data

  if (!staff) return <span className="text-[13px] text-muted-foreground">ТТН ще не створено</span>
  if (!view || !f || !errors) return <Skeleton className="col-span-3 h-32" />

  const run = async (failed: string, p: Promise<void>) => {
    setBusy(true)
    await attempt(failed)(p, () => undefined)
    setBusy(false)
  }
  const field = (label: string, value: string, good: boolean) => (
    <div className="flex min-w-0 flex-col">
      <span className="text-xs leading-4 text-muted-foreground">{label}</span>
      <span className={cn('num flex min-w-0 items-center gap-1 text-[13px]', !good && 'text-destructive')}>
        <span className="truncate" title={value}>
          {value || 'не вказано'}
        </span>
        {good ? <span className="text-success">✓</span> : <CircleAlert className="size-3.5 flex-none" />}
      </span>
    </div>
  )
  const has = (...keys: string[]) => !keys.some((k) => errors.missing.has(k))
  const seatsOk = errors.seats.every((s) => !Object.keys(s).length) && ![...errors.missing].some((k) => /^\d/.test(k))
  return (
    <>
      <div className="flex flex-col gap-2">
        <span className="flex items-center gap-2 text-[13px] font-medium">
          <IcoTile tone="primary">
            <Sparkles />
          </IcoTile>
          Текст для ТТН
        </span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Текст для ТТН"
          className="min-h-[88px] w-full resize-none rounded-md border border-input-soft bg-background px-3 py-2 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
        <Button
          variant="secondary"
          size="sm"
          className="self-end"
          disabled={!text.trim() || busy}
          onClick={() =>
            void run(
              'Не розпізнано',
              recognize(f, text).then(setRead),
            )
          }
        >
          <RefreshCw />
          Розпізнати
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between">
          <SecHead icon={<Package />}>{read ? 'Розпізнано' : 'Із замовлення'}</SecHead>
          {onRequisites && (
            <Button variant="ghost" size="icon-sm" aria-label="Змінити місто й відділення замовлення" title="Змінити місто й відділення замовлення" onClick={onRequisites}>
              <PencilLine />
            </Button>
          )}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] phone:grid-cols-1 gap-x-3 gap-y-2">
          {field('Отримувач', f.recipient, has('recipient'))}
          {field('Телефон', formatPhone(f.phone), has('phone') && !errors.phone)}
          {field('Місто', f.city, has('city'))}
          {field(KIND_LABEL[f.kind], f.kind === 'address' ? (f.street ? placeOf(f) : '') : pointText(f.point), has('point', 'street', 'house'))}
          {field('Вага / місця', `${dec(Math.round(f.seats.reduce((n, s) => n + s.weight, 0) * 100) / 100)} кг · ${f.seats.length} ${plural(f.seats.length, ['місце', 'місця', 'місць'])}`, seatsOk)}
          {field('Платник доставки', PAYER_LABEL[f.payer], true)}
          {field('Габарити', `${[f.seats[0].length, f.seats[0].width, f.seats[0].height].map(dec).join(' × ')} см`, seatsOk)}
          {field('Оголошена вартість', formatMoney(f.declared, 0), has('declared') && !errors.declared)}
        </div>
      </div>
      <div className="flex flex-col gap-2 text-[13px]">
        <SecHead icon={<Plus />}>Створення</SecHead>
        {view.blocked ? (
          <Note tone="bad">{view.blocked}</Note>
        ) : (
          <>
            <span>
              <span className="text-muted-foreground">Відправник </span>
              {view.senderName} · {f.senderCity}, {fromPoint(f.senderPoint)}
            </span>
            <span className="num">
              <span className="text-muted-foreground">Дата відправки </span>
              {formatDate(`${f.date}T00:00:00`)}
            </span>
            <span className="num">
              <span className="text-muted-foreground">Вартість доставки </span>
              {ok && quote ? `≈ ${formatMoney(quote.cost, 0)}` : '—'}
            </span>
            {view.unpaid && <Note tone="warn">Замовлення не оплачено</Note>}
          </>
        )}
        <Button
          className="mt-1"
          disabled={!ok || busy || Boolean(view.blocked)}
          aria-busy={busy || undefined}
          onClick={() =>
            void run(
              'ТТН не створено',
              writes.create(f).then((v) => void toast.success(`ТТН ${ttnText(v.shipment!.ttn)} створено`)),
            )
          }
        >
          <Plus />
          Створити ТТН
        </Button>
        <Button variant="ghost" size="sm" disabled={busy || Boolean(view.blocked)} onClick={() => open({ type: 'form', order, draft: read ?? undefined })}>
          <PencilLine />
          Заповнити вручну
        </Button>
      </div>
    </>
  )
}
