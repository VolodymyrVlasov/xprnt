import { Copy, LoaderCircle, Send, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { FormStopDialog } from '@/features/chats/AiParts'
import type { FormDiff } from '@/features/chats/aiTypes'
import type { ChatView } from '@/features/chats/types'
import { shortTime, textareaClass } from '@/features/chats/view'
import { MESSAGE_CHANNEL, VAR_LABEL } from '@/features/settings/model'
import type { MessageChannel, MessageVar, OrderConfirmation } from '@/features/settings/types'
import { formatPhone } from '@/lib/phone'
import { cn } from '@/lib/utils'

import { closeOrderSend, useConfirmation, useConfirmationWrites, useOrderSend } from './api'

/** mounted once by the layout */
export function OrderSend() {
  const { target } = useOrderSend()
  return target && <Loader key={target.order} {...target} />
}

function Loader({ order, offer, channel }: { order: string; offer?: boolean; channel?: MessageChannel }) {
  const { data, error } = useConfirmation(order)
  const unwanted = offer && data?.mode === 'off'
  useEffect(() => {
    if (error) toast.error('Не вдалося відкрити вікно', { description: error.message })
    if (error || unwanted) closeOrderSend()
  }, [error, unwanted])
  // offered by the program: nothing flashes before it is known that the window is wanted
  if (unwanted || error || (offer && !data)) return null
  return data ? <Window order={order} data={data} from={channel} /> : <Frame order={order}><Skeleton className="h-96" /></Frame>
}

const Frame = ({ order, busy, children }: { order: string; busy?: boolean; children: React.ReactNode }) => (
  <Dialog open onOpenChange={(v) => !v && !busy && closeOrderSend()}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-auto sm:max-w-[640px]">
      <DialogHeader>
        <DialogTitle>Надіслати клієнту</DialogTitle>
        <DialogDescription>Замовлення {order}</DialogDescription>
      </DialogHeader>
      {children}
    </DialogContent>
  </Dialog>
)

function Window({ order, data, from }: { order: string; data: OrderConfirmation; from?: MessageChannel }) {
  const navigate = useNavigate()
  const writes = useConfirmationWrites(order)
  const [channel, setChannel] = useState(from && data.channels.some((c) => c.channel === from) ? from : data.channel)
  const [text, setText] = useState(data.text)
  const [busy, setBusy] = useState(false)
  const [stop, setStop] = useState<{ diffs: FormDiff[]; chat: ChatView } | null>(null)
  const to = data.channels.find((c) => c.channel === channel)?.address
  // no ready time and the like
  const gap = /\{([^{}]*)\}/.exec(text)?.[1]
  const { sent } = data

  const send = async (force = false) => {
    setBusy(true)
    try {
      const r = await writes.send({ channel: channel!, text: text.trim(), force })
      if (!r.sent) return setStop(r)
      toast.success(`Замовлення ${order} надіслано`, { description: `${MESSAGE_CHANNEL[channel!]} · ${data.client}` })
      closeOrderSend()
    } catch (e) {
      toast.error('Не вдалося надіслати', { description: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text.trim())
    } catch {
      return void toast.error('Не вдалося скопіювати')
    }
    toast.success('Текст скопійовано')
    // the record in the history is not worth an error over a copied text
    await writes.copied().catch(() => undefined)
  }

  if (stop)
    return (
      <FormStopDialog
        chat={stop.chat}
        diffs={stop.diffs}
        busy={busy}
        onClose={() => setStop(null)}
        onForce={() => void send(true)}
        onOpenOrder={closeOrderSend}
        onJump={(message) => {
          closeOrderSend()
          void navigate(`/chats?chat=${encodeURIComponent(stop.chat.id)}`, { state: { message } })
        }}
      />
    )
  return (
    <Frame order={order} busy={busy}>
      {sent && (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">
          <TriangleAlert className="mt-0.5 size-4 flex-none" />
          <span className="flex flex-col">
            <span className="font-medium">
              Уже надіслано: <span className="num">{shortTime(sent.at)}</span> · {MESSAGE_CHANNEL[sent.channel]} · {sent.author}
            </span>
            {data.changed && <span>Відтоді замовлення змінено.</span>}
          </span>
        </div>
      )}
      <div className="grid grid-cols-[160px_1fr] gap-3 phone:grid-cols-1">
        <Field label="Канал">
          <Select value={channel ?? ''} disabled={busy || !data.channels.length} onValueChange={(v) => setChannel(v as MessageChannel)}>
            <SelectTrigger className="w-full" aria-label="Канал">
              <SelectValue placeholder="Немає куди писати" />
            </SelectTrigger>
            <SelectContent>
              {data.channels.map((c) => (
                <SelectItem key={c.channel} value={c.channel}>
                  {MESSAGE_CHANNEL[c.channel]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Кому">
          <Input disabled className="num" aria-label="Кому" value={[data.client, to?.startsWith('+') ? formatPhone(to) : to].filter(Boolean).join(' · ')} />
        </Field>
      </div>
      <Field label="Текст" error={gap === undefined ? undefined : `Замініть {${gap}}: ${VAR_LABEL[gap as MessageVar]?.toLowerCase() ?? 'дані'} не вказано`}>
        <textarea disabled={busy} className={cn(textareaClass, 'h-[min(440px,50dvh)] resize-none leading-5 phone:h-[45dvh]')} value={text} onChange={(e) => setText(e.target.value)} aria-invalid={gap !== undefined || undefined} aria-label="Текст повідомлення" />
      </Field>
      <div className="flex gap-2 phone:flex-wrap">
        <Button disabled={busy || !to || !text.trim() || gap !== undefined} aria-busy={busy || undefined} onClick={() => void send()}>
          {busy ? <LoaderCircle className="animate-spin" /> : <Send />}
          {sent ? 'Надіслати ще раз' : 'Надіслати'}
        </Button>
        <Button variant="outline" disabled={busy || !text.trim()} onClick={() => void copy()}>
          <Copy />
          Копіювати текст
        </Button>
        <Button variant="ghost" disabled={busy} onClick={closeOrderSend}>
          Не зараз
        </Button>
      </div>
    </Frame>
  )
}
