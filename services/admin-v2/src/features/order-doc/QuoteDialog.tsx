import { addDays, format } from 'date-fns'
import { Copy, Download, FileText, MessageSquare, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { useBranches } from '@/components/order/requisites/api'
import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { now } from '@/lib/clock'
import { formatInt, formatMoney } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import type { OrderDoc } from '@/types/orderDoc'

type View = 'chat' | 'pdf' | 'screen'

/**
 * «Комерційна пропозиція» (Order-Quote) for an order in «Розрахунок»: text for a chat (editable before
 * copying), PDF and an on-screen view to show the client.
 */
export function QuoteDialog({ doc, contactName, open, onOpenChange }: { doc: OrderDoc; contactName: string; open: boolean; onOpenChange: (v: boolean) => void }) {
  const until = format(addDays(now(), 3), 'dd.MM.yyyy')
  const total = Number(doc.total_price)
  const lines = doc.items.map((i, n) => `${n + 1}. ${i.name}${i.params ? `, ${i.params.split(' · ').slice(1).join(', ')}` : ''} — ${formatInt(i.qty)} ${i.unit} — ${formatMoney(i.price - i.discount)}`)
  const branch = useBranches().data?.find((b) => b.workshop)
  const [view, setView] = useState<View>('chat')
  const [text, setText] = useState(
    [
      `Добрий день, ${contactName.split(' ')[0]}!`,
      '',
      `Розрахунок за замовленням ${doc.number}:`,
      '',
      ...lines,
      '',
      ...(doc.discount_auto ? [`Знижка за обсягом: −${formatMoney(doc.discount_auto)}`] : []),
      `Разом: ${formatMoney(total)}`,
      '',
      'Товар готовий за 2 робочі дні після погодження макетів.',
      `Пропозиція дійсна до ${until}.`,
      ...(branch ? ['', `xprnt · ${branch.address} · ${formatPhone(branch.phone)}`] : []),
    ].join('\n'),
  )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>Комерційна пропозиція</DialogTitle>
          <DialogDescription>
            {doc.number} · {doc.customer_name} · дійсна до {until}
          </DialogDescription>
        </DialogHeader>
        <Segmented<View>
          ariaLabel="Вигляд пропозиції"
          value={view}
          onChange={setView}
          className="w-full [&>button]:flex-1 [&>button]:justify-center"
          options={[
            { value: 'chat', label: (<><MessageSquare />Текст для чату</>) },
            { value: 'pdf', label: (<><FileText />PDF</>) },
            { value: 'screen', label: (<><Smartphone />На екрані</>) },
          ]}
        />
        {view === 'chat' ? (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label="Текст пропозиції"
            className="min-h-[300px] w-full resize-y rounded-md border border-input-soft bg-background px-3.5 py-2.5 text-[13px] leading-5 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
        ) : (
          <div className={view === 'pdf' ? 'mx-auto w-full max-w-[460px] rounded-md border bg-white p-6 text-[12px] text-zinc-900 shadow-xs' : 'rounded-lg border bg-card p-5 text-[15px]'}>
            <div className="mb-3 flex items-baseline justify-between">
              <b className="text-base">xprnt</b>
              <span className="text-muted-foreground">Комерційна пропозиція · {doc.number}</span>
            </div>
            <div className="mb-3">Для: {doc.customer_name}</div>
            {doc.items.map((i) => (
              <div key={i.id} className="flex justify-between gap-4 border-b py-1.5">
                <span>
                  {i.name} · {formatInt(i.qty)} {i.unit}
                </span>
                <span className="num">{formatMoney(i.price - i.discount)}</span>
              </div>
            ))}
            {doc.discount_auto > 0 && (
              <div className="flex justify-between py-1.5 text-muted-foreground">
                <span>Знижка за обсягом</span>
                <span className="num">−{formatMoney(doc.discount_auto)}</span>
              </div>
            )}
            <div className="flex justify-between py-2 font-semibold">
              <span>Разом</span>
              <span className="num">{formatMoney(total)}</span>
            </div>
            <div className="text-muted-foreground">Пропозиція дійсна до {until} · товар готовий за 2 робочі дні після погодження макетів</div>
          </div>
        )}
        <DialogFooter className="items-center sm:justify-between">
          <span className="text-xs text-muted-foreground">{view === 'chat' ? 'Текст можна відредагувати перед копіюванням' : ''}</span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Закрити
            </Button>
            {view === 'chat' ? (
              <Button
                onClick={() => {
                  void navigator.clipboard?.writeText(text)
                  toast.success('Текст пропозиції скопійовано', { description: 'Вставте його в чат клієнту' })
                }}
              >
                <Copy />
                Копіювати текст
              </Button>
            ) : (
              <Button onClick={() => window.print()}>
                <Download />
                {view === 'pdf' ? 'Завантажити PDF' : 'Друк'}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
