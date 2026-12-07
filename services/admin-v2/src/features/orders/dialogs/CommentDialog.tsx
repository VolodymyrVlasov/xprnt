import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useBusyStore } from '@/lib/busy'
import { formatInt, plural } from '@/lib/format'
import type { Order } from '@/types'

import { addComments } from '../api'

const MAX = 2000

/** Orders-Comment: one internal comment into the feed of every selected order. */
export function CommentDialog({ open, onOpenChange, selected }: { open: boolean; onOpenChange: (v: boolean) => void; selected: Order[] }) {
  const [text, setText] = useState('')
  const [notify, setNotify] = useState(true)
  const [busy, setBusy] = useState(false)
  const n = selected.length

  const submit = async () => {
    if (!text.trim()) return
    setBusy(true)
    try {
      await addComments(
        selected.map((o) => o.id),
        text.trim(),
        notify,
      )
      onOpenChange(false)
      setText('')
      const { start, finish } = useBusyStore.getState()
      finish(start(''), 'ok', `Коментар додано до ${n} ${plural(n, ['замовлення', 'замовлень', 'замовлень'])}`)
    } catch {
      toast.error('Не вдалося додати коментар')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent
        className="w-[520px] gap-4 sm:max-w-[520px]"
        showCloseButton={false}
        aria-busy={busy}
        onEscapeKeyDown={(e) => busy && e.preventDefault()}
        onInteractOutside={(e) => busy && e.preventDefault()}
      >
        <DialogHeader className="gap-1">
          <DialogTitle className="text-xl leading-7 tracking-[-0.01em]">
            Коментар до {n} {plural(n, ['замовлення', 'замовлень', 'замовлень'])}
          </DialogTitle>
          <DialogDescription>
            {selected.slice(0, 5).map((o, i) => (
              <span key={o.id}>
                {i > 0 && ', '}
                <span className="mono">{o.number}</span>
              </span>
            ))}
            {n > 5 && ` +${n - 5}`} — коментар зʼявиться у стрічці кожного.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="bulk-comment">Коментар</Label>
          <textarea
            id="bulk-comment"
            autoFocus
            disabled={busy}
            value={text}
            maxLength={MAX}
            onChange={(e) => setText(e.target.value)}
            placeholder="Внутрішній коментар — клієнт його не бачить. @ — згадати колегу"
            className="min-h-[96px] w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:bg-muted"
          />
          <span className="num text-[13px] leading-[18px] text-muted-foreground">
            {formatInt(text.length)} / {formatInt(MAX)}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <Label htmlFor="bulk-notify" className="font-normal">
            Сповістити виконавців
          </Label>
          <Switch id="bulk-notify" checked={notify} disabled={busy} onCheckedChange={setNotify} />
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            Скасувати
          </Button>
          <Button disabled={busy || !text.trim()} onClick={submit} aria-busy={busy}>
            {busy && <LoaderCircle className="animate-spin" />}
            {busy ? 'Додаємо…' : 'Додати коментар'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
