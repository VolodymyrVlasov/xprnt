import { ArrowRight, ClipboardList, LoaderCircle, MessageCircleQuestion, RefreshCw, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { startOrderWith } from '@/features/order-new/draft'
import { formatInt, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { FLAG_LABEL } from './ai'
import type { AiDraft, AiPoint, AiRequisites, AiSummary, ChatFlag, FormDiff } from './aiTypes'
import { useSaveRequisites } from './api'
import { ChannelMark, Empty } from './parts'
import type { ChatMessage, ChatView, OrderForm } from './types'
import { dayTime, hm, shortTime } from './view'

const failed = (e: unknown) => toast.error((e as Error).message)
const th = 'h-10 bg-muted px-3 text-left font-medium text-muted-foreground'
const td = 'px-3 py-2.5'

export const FlagBadge = ({ flag }: { flag: ChatFlag }) => <Badge className={cn('flex-none rounded-sm', flag === 'complaint' ? 'bg-destructive/10 text-destructive' : 'bg-warning-soft text-warning')}>{FLAG_LABEL[flag]}</Badge>

/** «Пропозиція ШІ» over the input (Chat-AI-Draft, Chat-AI-Auto). */
export function DraftBox({ draft, busy, onInsert, onSendNow, onHold, onHide }: { draft: AiDraft; busy: boolean; onInsert: (text: string) => void; onSendNow: () => void; onHold: () => void; onHide: () => void }) {
  const [n, setN] = useState(0)
  const text = draft.variants[n % draft.variants.length]
  return (
    <section aria-label="Пропозиція ШІ" className="flex flex-col gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2.5 text-[13px] leading-5">
      <div className="flex min-h-6 items-center gap-1.5 text-primary">
        <Sparkles className="size-3.5 flex-none" />
        <b className="font-semibold">Пропозиція ШІ</b>
        {draft.sendAt && <span className="num">· надішлеться о {hm(draft.sendAt)}</span>}
        <span className="flex-1" />
        {draft.variants.length > 1 && (
          <Button variant="ghost" size="icon-xs" aria-label="Інший варіант" title="Інший варіант" onClick={() => setN(n + 1)}>
            <RefreshCw />
          </Button>
        )}
        {!draft.sendAt && (
          <Button variant="ghost" size="icon-xs" aria-label="Прибрати пропозицію" title="Прибрати" onClick={onHide}>
            <X />
          </Button>
        )}
      </div>
      <span className="max-h-[100px] overflow-auto">{text}</span>
      <div className="flex gap-2 phone:gap-1 phone:[&>button]:px-2.5">
        {draft.sendAt && (
          <Button variant="outline" size="sm" disabled={busy} onClick={onSendNow}>
            Надіслати зараз
          </Button>
        )}
        <Button variant="outline" size="sm" disabled={busy} onClick={() => onInsert(text)}>
          Вставити
        </Button>
        {draft.sendAt && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={onHold}>
            Не надсилати
          </Button>
        )}
      </div>
    </section>
  )
}

/** The order form in the feed (Chat-AI-Form). */
export function FormTile({ form }: { form: OrderForm }) {
  const rows: [string, string][] = [
    ['Готовність', form.finishAt ? dayTime(form.finishAt) : 'не вказано'],
    ['Доставка', form.delivery],
    ...(form.total ? ([['Сума', formatMoney(form.total)]] as [string, string][]) : []),
  ]
  return (
    <div className="w-[340px] max-w-full overflow-hidden rounded-lg border bg-card text-[13px] leading-[18px]">
      <div className="flex min-h-10 items-center gap-2 border-b bg-muted px-3 font-semibold">
        <ClipboardList className="size-4" />
        <span>
          Замовлення <span className="mono font-normal">{form.orderNumber}</span>
        </span>
      </div>
      {form.items.map((i, n) => (
        <div key={n} className="flex justify-between gap-3 border-b px-3 py-2.5">
          <span className="flex min-w-0 flex-col">
            <span>{i.name}</span>
            <span className="text-xs text-muted-foreground">{i.params}</span>
          </span>
          <span className="num whitespace-nowrap">
            {formatInt(i.qty)} {i.unit}
          </span>
        </div>
      ))}
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 px-3 py-2.5">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className={cn('num m-0 text-right', k === 'Сума' && 'font-semibold')}>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

const Where = ({ m }: { m: ChatMessage | undefined }) =>
  m ? (
    <span className="num inline-flex flex-none items-center gap-1.5 text-xs font-normal text-muted-foreground">
      <ChannelMark channel={m.channel} size={16} />
      {shortTime(m.at)}
    </span>
  ) : null

/** «Підсумок» in the right panel (Chat-AI-Summary): a click shows the message. */
export function SummaryPanel({ chat, onJump, onOrder }: { chat: ChatView; onJump: (id: string) => void; onOrder: () => void }) {
  const s = chat.ai.summary
  const parts: [string, keyof AiSummary][] = [
    ['Хоче', 'wants'],
    ['Домовились', 'agreed'],
    ['Зʼясувати', 'open'],
  ]
  const point = (p: AiPoint, i: number) => (
    <button key={i} type="button" title="Показати повідомлення" onClick={() => onJump(p.messageId)} className="flex w-full cursor-pointer items-baseline justify-between gap-2.5 rounded-md bg-transparent px-2 py-1.5 text-left text-[13px] leading-[18px] hover:bg-accent">
      {p.text}
      <Where m={chat.messages.find((m) => m.id === p.messageId)} />
    </button>
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      {!s && <Empty>Підсумку ще немає</Empty>}
      {s &&
        parts
          .filter(([, k]) => s[k].length > 0)
          .map(([title, k]) => (
            <section key={k} aria-label={title} className="flex flex-col border-b px-2 py-3 last:border-b-0">
              <h2 className="m-0 px-2 pb-1 text-[13px] font-semibold">{title}</h2>
              {s[k].map(point)}
            </section>
          ))}
      {chat.ai.order && (
        <div className="p-4">
          <Button variant="outline" className="w-full" onClick={onOrder}>
            <Sparkles />
            Замовлення з розмови
          </Button>
        </div>
      )}
    </div>
  )
}

function Box({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: React.ReactNode }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn('max-h-[calc(100dvh-2rem)] overflow-auto', wide ? 'sm:max-w-[720px]' : 'sm:max-w-[600px]')}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">{title}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

/** «Замовлення з розмови» (Chat-AI-Order): what was found, what is missing, the price of the calculator. */
export function AiOrderDialog({ chat, onClose, onAsk, onJump }: { chat: ChatView; onClose: () => void; onAsk: (text: string) => void; onJump: (id: string) => void }) {
  const navigate = useNavigate()
  const o = chat.ai.order
  if (!o) return null
  return (
    <Box title="Замовлення з розмови" onClose={onClose}>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th className={cn(th, 'w-[110px]')}>Поле</th>
            <th className={th}>З розмови</th>
            <th className={cn(th, 'w-[120px] text-right')}>Повідомлення</th>
          </tr>
        </thead>
        <tbody>
          {o.known.map((k) => (
            <tr key={k.label} className="border-b">
              <td className={cn(td, 'text-muted-foreground')}>{k.label}</td>
              <td className={cn(td, 'font-medium')}>{k.value}</td>
              <td className={cn(td, 'text-right')}>
                {k.messageId && (
                  <button type="button" title="Показати повідомлення" className="cursor-pointer bg-transparent p-0" onClick={() => onJump(k.messageId!)}>
                    <Where m={chat.messages.find((m) => m.id === k.messageId)} />
                  </button>
                )}
              </td>
            </tr>
          ))}
          {o.missing.map((label) => (
            <tr key={label} className="border-b">
              <td className={cn(td, 'text-muted-foreground')}>{label}</td>
              <td colSpan={2} className={cn(td, 'font-medium text-warning')}>
                не вказано
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3.5 py-2.5">
        <span className="flex min-w-0 flex-col">
          <span className="text-[13px] font-medium">{o.item.name}</span>
          <span className="num text-xs text-muted-foreground">
            {o.item.params} · {formatInt(o.item.qty)} {o.item.unit}
            {o.item.qty > o.asked && ', цілі аркуші'}
          </span>
        </span>
        <b className="num text-lg font-semibold whitespace-nowrap">{formatMoney(o.item.price)}</b>
      </div>
      <div className="flex gap-2">
        <Button
          onClick={() => {
            startOrderWith([o.item])
            void navigate('/orders/new', chat.contactId ? { state: { pick: { contactId: chat.contactId } } } : undefined)
          }}
        >
          <ArrowRight />
          Відкрити в замовленні
        </Button>
        {o.missing.length > 0 && (
          <Button variant="outline" onClick={() => onAsk(o.question)}>
            <MessageCircleQuestion />
            Запитати в клієнта
          </Button>
        )}
        <Button variant="ghost" onClick={onClose}>
          Скасувати
        </Button>
      </div>
    </Box>
  )
}

/** The check has stopped the form (Chat-AI-Stop). */
export function FormStopDialog({ chat, diffs, busy, onClose, onForce, onJump }: { chat: ChatView; diffs: FormDiff[]; busy: boolean; onClose: () => void; onForce: () => void; onJump: (id: string) => void }) {
  const navigate = useNavigate()
  return (
    <Box title={`Форму ${chat.orderNumber} не надіслано`} onClose={onClose}>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            {['Розбіжність', 'У розмові', 'У замовленні'].map((h) => (
              <th key={h} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {diffs.map((d) => (
            <tr key={d.label} className="border-b">
              <td className={td}>{d.label}</td>
              <td className={td}>
                <button type="button" title="Показати повідомлення" onClick={() => onJump(d.messageId)} className="num flex cursor-pointer items-center gap-2 bg-transparent p-0 font-semibold text-primary">
                  {d.said}
                  <Where m={chat.messages.find((m) => m.id === d.messageId)} />
                </button>
              </td>
              <td className={cn(td, 'num font-semibold text-destructive')}>{d.form}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex gap-2">
        <Button onClick={() => void navigate(`/orders/${chat.orderNumber}`)}>
          <ArrowRight />
          Відкрити замовлення
        </Button>
        <Button variant="outline" disabled={busy} onClick={onForce}>
          {busy && <LoaderCircle className="animate-spin" />}
          Надіслати все одно
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Скасувати
        </Button>
      </div>
    </Box>
  )
}

/** Requisites read from a file against the card of the company (Chat-AI-Requisites). */
export function RequisitesDialog({ file, data, onClose }: { file: string; data: AiRequisites; onClose: () => void }) {
  const changed = data.fields.filter((f) => f.was !== f.value)
  const [off, setOff] = useState<string[]>([])
  const picked = changed.filter((f) => !off.includes(f.key))
  const save = useSaveRequisites()
  return (
    <Box title={`Реквізити з ${file}`} wide onClose={onClose}>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th className={cn(th, 'w-9')} />
            {['Поле', 'У картці', 'У файлі'].map((h) => (
              <th key={h} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.fields.map((f) => {
            const on = f.was !== f.value
            return (
              <tr key={f.key} className="border-b">
                <td className={td}>
                  <Checkbox aria-label={f.label} disabled={!on} checked={on && !off.includes(f.key)} onCheckedChange={(v) => setOff(v ? off.filter((k) => k !== f.key) : [...off, f.key])} />
                </td>
                <td className={cn(td, 'text-muted-foreground')}>{f.label}</td>
                <td className={cn(td, 'num')}>{f.was ?? '—'}</td>
                <td className={cn(td, 'num', on ? 'font-semibold' : 'text-muted-foreground')}>{on ? f.value : 'без змін'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="flex gap-2">
        <Button
          disabled={!picked.length || save.isPending}
          onClick={() =>
            save.mutate(
              { companyId: data.companyId, values: Object.fromEntries(picked.map((f) => [f.key, f.value])) },
              {
                onSuccess: () => {
                  onClose()
                  toast.success('Реквізити збережено', { description: data.company })
                },
                onError: failed,
              },
            )
          }
        >
          {save.isPending && <LoaderCircle className="animate-spin" />}
          Зберегти в картку
        </Button>
        <Button variant="outline" onClick={onClose}>
          Скасувати
        </Button>
      </div>
    </Box>
  )
}
