import { Printer } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { KeyValue } from '@/features/merged/parts'
import { formatMoney } from '@/lib/format'

import { closePrintOffer, printReceipt, usePrintOffer } from './print'

/** a receipt for cash is issued: a paper one is offered at once (Cash-Print) */
export function PrintOffer() {
  const offer = usePrintOffer((s) => s.offer)
  if (!offer) return null
  const { receipt: r, change } = offer
  return (
    <Dialog open onOpenChange={(v) => !v && closePrintOffer()}>
      <DialogContent style={{ maxWidth: 400 }} aria-describedby="">
        <DialogHeader>
          <DialogTitle>{r.kind === 'return' ? 'Чек повернення фіскалізовано' : 'Чек фіскалізовано'}</DialogTitle>
        </DialogHeader>
        <div className="num flex flex-col gap-2.5 text-sm">
          <KeyValue label="Фіскальний номер">{r.number}</KeyValue>
          <KeyValue label={r.kind === 'return' ? 'Видати готівкою' : 'Готівка'} strong>
            {formatMoney(r.amount)}
          </KeyValue>
          {change > 0 && (
            <KeyValue label="Решта" strong>
              {formatMoney(change)}
            </KeyValue>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={closePrintOffer}>
            Без друку
          </Button>
          <Button
            autoFocus
            onClick={() => {
              printReceipt(r.id, change)
              closePrintOffer()
            }}
          >
            <Printer />
            Друкувати чек
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
