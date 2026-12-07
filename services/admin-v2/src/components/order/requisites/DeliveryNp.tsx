import { Banknote, Building2, CircleAlert, Clock4, Copy, MapPin, Package, PencilLine, Phone, Plus, Sparkles, UserRound, Wallet } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { Avatar, IcoTile, Line, SecHead, Stages } from './parts'

const phoneFmt = (p: string) => p.replace(/^\+?380(\d{2})(\d{3})(\d{2})(\d{2})$/, '+380 $1 $2 $3 $4')
const ttnFmt = (t: string) => t.replace(/^(\d{5})(\d{4})(\d+)$/, '$1 $2 $3')

/** TTN created (Order-Detail-Delivery): number with copy, tracking, address and recipient — read only. */
export function NpTtnView({ ttn, city, point, recipient, phone, payer, total, stage }: { ttn: string; city: string; point: string; recipient: string; phone: string; payer: string; total: number; stage: number }) {
  return (
    <>
      <div className="flex flex-col gap-2">
        <span className="text-xs leading-4 text-muted-foreground">ТТН Нової Пошти</span>
        <span className="flex items-center gap-2">
          <span className="mono text-[26px] leading-8 font-semibold tracking-wide">{ttnFmt(ttn)}</span>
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
        <Stages done={stage} steps={[{ label: 'Створено' }, { label: 'Відправлено' }, { label: 'У дорозі' }, { label: 'Прибуло' }, { label: 'Отримано' }]} />
      </div>
      <div className="flex flex-col gap-1.5">
        <SecHead icon={<MapPin />}>Адреса</SecHead>
        <span className="text-[13px] font-medium">{point.replace(/^відд\./u, 'Відділення')}</span>
        <Line icon={<Building2 />}>{city}, вул. Хрещатик, 22</Line>
        <Line icon={<Clock4 />}>Пн–Нд 8:00–21:00</Line>
        <Line icon={<Package />}>1 місце · 1,2 кг · 30 × 20 × 10 см</Line>
      </div>
      <div className="flex flex-col gap-1.5">
        <SecHead icon={<UserRound />}>Отримувач</SecHead>
        <span className="flex items-center gap-2 text-[13px]">
          <Avatar name={recipient} />
          {recipient}
        </span>
        <Line icon={<Phone />} copy={phone}>
          <span className="num">{phoneFmt(phone)}</span>
        </Line>
        <Line icon={<Wallet />}>Оплата доставки — {payer}</Line>
        <Line icon={<Banknote />}>Оголошена вартість {formatMoney(total, 0)}</Line>
      </div>
    </>
  )
}

interface Parsed {
  recipient: string | null
  phone: string | null
  city: string | null
  warehouse: string | null
  weight: string | null
  places: number | null
  dims: string | null
}

/** «Розпізнати»: stands in for the AI extraction (nova-local) — regexes over pasted text. */
function parse(text: string): Parsed {
  const phone = text.match(/(\+?38)?0\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/)?.[0]?.replace(/[\s-]/g, '') ?? null
  const name = text.match(/([А-ЯІЇЄҐ][а-яіїєґʼ’']+\s[А-ЯІЇЄҐ][а-яіїєґʼ’']+)/u)?.[1] ?? null
  const city = text.match(/\b(Київ|Львів|Харків|Одеса|Дніпро|Вінниця|Полтава)/u)?.[1] ?? null
  const wh = text.match(/(?:відділення|відд\.?|НП)\s*№?\s*(\d{1,4})/iu)?.[1]
  const kg = text.match(/(\d+[.,]?\d*)\s*кг/u)?.[1]
  const pl = text.match(/(\d+)\s*(?:коробк|місц|пакет)/u)?.[1]
  const dims = text.match(/(\d+)\s*[×x*]\s*(\d+)\s*[×x*]\s*(\d+)/u)
  return {
    recipient: name,
    phone: phone ? (phone.startsWith('+') ? phone : `+38${phone.replace(/^38/, '')}`) : null,
    city,
    warehouse: wh ? `відд. №${wh}` : null,
    weight: kg ? kg.replace('.', ',') : null,
    places: pl ? Number(pl) : null,
    dims: dims ? `${dims[1]}×${dims[2]}×${dims[3]}` : null,
  }
}

/**
 * TTN not created yet (Order-Detail-Delivery-New): paste any text → «Розпізнати» → recognised fields
 * (✓ sure / ! missing — default substituted) → «Створити ТТН» (or «Заповнити вручну»).
 */
export function NpTtnNew({
  defaults,
  total,
  sender,
  onCreate,
  onManual,
  canCreate,
}: {
  defaults: { recipient: string; phone: string; city: string | null; warehouse: string | null; payer: string }
  total: number
  sender: string
  onCreate: (b: { recipient: string; phone: string; city: string; warehouse: string; weight: number; places: number }) => Promise<unknown>
  onManual: () => void
  canCreate: boolean
}) {
  const [text, setText] = useState(`${defaults.recipient}, ${defaults.phone}\n${defaults.city ?? 'Київ'}, НП ${defaults.warehouse ?? 'відділення 12'}\nоплата доставки за мій рахунок, 1 коробка ~1,2 кг`)
  const [p, setP] = useState<Parsed | null>(null)
  const [busy, setBusy] = useState<'parse' | 'create' | null>(null)
  const field = (label: string, value: string | null, fallback: string) => (
    <div className="flex flex-col">
      <span className="text-xs leading-4 text-muted-foreground">{label}</span>
      <span className={cn('flex items-center gap-1 text-[13px]', !value && 'text-destructive')}>
        {value ?? `не вказано · ${fallback}`}
        {value ? <span className="text-success">✓</span> : <CircleAlert className="size-3.5" />}
      </span>
    </div>
  )
  const r = p ?? null
  return (
    <>
      <div className="flex flex-col gap-2">
        <span className="flex items-center gap-2 text-[13px] font-medium">
          <IcoTile tone="primary">
            <Sparkles />
          </IcoTile>
          Текст для ТТН
          <span className="text-xs font-normal text-muted-foreground">вставте з чату, листа чи нотатки</span>
        </span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Текст для ТТН"
          className="min-h-[88px] w-full resize-none rounded-md border border-input-soft bg-background px-3 py-2 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs leading-4 text-muted-foreground">ШІ розпізнає отримувача, телефон, місто, відділення, вагу й платника</span>
          <Button
            variant="outline"
            size="sm"
            disabled={!text.trim() || busy !== null}
            onClick={() => {
              setBusy('parse')
              window.setTimeout(() => {
                setP(parse(text))
                setBusy(null)
              }, 700)
            }}
          >
            <Sparkles />
            Розпізнати
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <SecHead icon={<Sparkles />}>Розпізнано</SecHead>
        {r ? (
          <div className="grid grid-cols-2 gap-x-3 gap-y-2">
            {field('Отримувач', r.recipient, defaults.recipient)}
            {field('Телефон', r.phone ? phoneFmt(r.phone) : null, defaults.phone)}
            {field('Місто', r.city, defaults.city ?? 'Київ')}
            {field('Відділення', r.warehouse, defaults.warehouse ?? '—')}
            {field('Вага / місця', r.weight ? `${r.weight} кг · ${r.places ?? 1} місце` : null, '1 кг · 1 місце')}
            {field('Платник доставки', defaults.payer, defaults.payer)}
            {field('Габарити', r.dims, '30×20×10')}
            {field('Оголошена вартість', formatMoney(total, 0), '—')}
          </div>
        ) : (
          <span className="text-[13px] text-muted-foreground">Вставте текст і натисніть «Розпізнати»</span>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <SecHead icon={<Plus />}>Створення</SecHead>
        <span className="text-[13px]">
          <span className="text-muted-foreground">Відправник </span>
          {sender}
        </span>
        <span className="text-[13px]">
          <span className="text-muted-foreground">Дата відправки </span>
          <span className="num">27.11.2026</span>
        </span>
        <span className="text-[13px]">
          <span className="text-muted-foreground">Вартість доставки </span>≈ 85 ₴
        </span>
        <Button
          className="mt-1"
          disabled={!r || !canCreate || busy !== null}
          aria-busy={busy === 'create' || undefined}
          onClick={async () => {
            if (!r) return
            setBusy('create')
            try {
              await onCreate({
                recipient: r.recipient ?? defaults.recipient,
                phone: r.phone ?? defaults.phone,
                city: r.city ?? defaults.city ?? 'Київ',
                warehouse: r.warehouse ?? defaults.warehouse ?? 'відд. №1',
                weight: Number((r.weight ?? '1').replace(',', '.')),
                places: r.places ?? 1,
              })
            } finally {
              setBusy(null)
            }
          }}
        >
          <Plus />
          Створити ТТН
        </Button>
        <Button variant="ghost" size="sm" onClick={onManual}>
          <PencilLine />
          Заповнити вручну
        </Button>
      </div>
    </>
  )
}
