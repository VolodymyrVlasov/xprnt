import { format } from 'date-fns'
import { ArrowRight } from 'lucide-react'
import { useState } from 'react'

import { Avatar } from '@/components/order/requisites/parts'
import { HistoryPanel } from '@/components/shared/HistoryPanel'
import { cn } from '@/lib/utils'

import { useProductHistory } from './api'
import type { ProductChange } from './types'

/** «Хронологія змін» of a product: who saved it, when and what became different */
export function ProductHistory({ product, onClose }: { product: { id: string; name: string } | null; onClose: () => void }) {
  const q = useProductHistory(product?.id ?? null)
  return (
    <HistoryPanel open={product !== null} onClose={onClose} name={product?.name} events={q.data} failed={q.isError}>
      {(e) => (
        <div className="flex items-start gap-3 border-b py-3 last:border-b-0">
          <span className="num w-11 flex-none pt-1.5 text-[13px] text-muted-foreground">{format(new Date(e.at), 'HH:mm')}</span>
          <Avatar name={e.author} />
          <div className="flex min-w-0 flex-1 flex-col gap-2 text-[13px]" title={e.author}>
            <span className="pt-1.5">{e.text}</span>
            {e.changes.map((c, i) => (
              <Change key={i} c={c} />
            ))}
          </div>
        </div>
      )}
    </HistoryPanel>
  )
}

const LINES = 6

function Change({ c }: { c: ProductChange }) {
  const [all, setAll] = useState(false)
  const lines = [...(c.removed ?? []).map((text) => ({ text, minus: true })), ...(c.added ?? []).map((text) => ({ text, minus: false }))]
  const shown = all ? lines : lines.slice(0, LINES)
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{c.label}</span>
      {c.to !== undefined && (
        <span className="num flex flex-wrap items-center gap-x-1.5 break-words">
          <s className="min-w-0 text-muted-foreground">{c.from}</s>
          <ArrowRight className="size-3.5 flex-none text-muted-foreground" />
          <span className="min-w-0">{c.to}</span>
        </span>
      )}
      {c.to === undefined && lines.length === 0 && <span>змінено</span>}
      {shown.map((l, i) => (
        <span key={i} className={cn('flex gap-1.5', c.code && 'mono text-xs leading-[18px]')}>
          <span aria-label={l.minus ? 'Прибрано' : 'Додано'} className={cn('w-2.5 flex-none text-center', l.minus ? 'text-destructive' : 'text-success')}>
            {l.minus ? '−' : '+'}
          </span>
          <span className={cn('min-w-0 break-words', l.minus && 'text-muted-foreground')}>{l.text}</span>
        </span>
      ))}
      {lines.length > shown.length && (
        <button type="button" className="num cursor-pointer self-start border-none bg-transparent p-0 text-xs text-primary" onClick={() => setAll(true)}>
          Ще {lines.length - shown.length}
        </button>
      )}
    </div>
  )
}
