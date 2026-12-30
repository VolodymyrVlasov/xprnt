import { Printer, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Skeleton } from '@/components/ui/skeleton'
import { attempt } from '@/features/money/form'
import { Note } from '@/features/money/parts'
import { useCopies } from '@/features/print-forms/api'
import { ApiError } from '@/lib/api'
import { REAL_DELIVERY } from '@/lib/env'

import { useLabels, useMarking, useShipment, useShipmentDialog, useShipmentWrites } from './api'
import { placeOf, ttnText } from './model'
import { TtnDialog } from './TtnForm'
import { TtnLabel } from './TtnLabel'

/** mounted once by the journal of orders and by the order document */
export function ShipmentDialogs() {
  const { target, close } = useShipmentDialog()
  if (target?.type === 'form') return <TtnDialog key={target.order} order={target.order} draft={target.draft} onClose={close} />
  if (target?.type === 'delete') return <DeleteDialog order={target.order} onClose={close} />
  if (target?.type === 'labels') return REAL_DELIVERY ? <MarkingDialog orders={target.orders} onClose={close} /> : <LabelsDialog orders={target.orders} onClose={close} />
  return null
}

function DeleteDialog({ order, onClose }: { order: string; onClose: () => void }) {
  const s = useShipment(order).data?.shipment
  const writes = useShipmentWrites(order)
  return (
    <FormDialog
      title="Видалити ТТН?"
      width={480}
      onClose={onClose}
      action={{
        label: 'Видалити',
        icon: <Trash2 />,
        destructive: true,
        disabled: !s,
        run: () =>
          attempt('ТТН не видалено')(writes.remove(), () => {
            toast.success('ТТН видалено')
            onClose()
          }),
      }}
    >
      {s ? (
        <span className="num text-sm">
          {ttnText(s.ttn)} · {s.recipient} · {s.city}, {placeOf(s)}
        </span>
      ) : (
        <Skeleton className="h-5" />
      )}
    </FormDialog>
  )
}

/** prints the markup alone, each label on its own page */
function printLabels(html: string) {
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
  frame.srcdoc = `<!doctype html><meta charset="utf-8"><title>Маркування ТТН</title><style>@page{size:100mm 100mm;margin:0}body{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}.ttn-label{break-after:page}.ttn-label:last-child{break-after:auto}</style>${html}`
  frame.onload = () => {
    const w = frame.contentWindow!
    w.onafterprint = () => frame.remove()
    w.focus()
    w.print()
  }
  document.body.append(frame)
}

/** the marking as Nova Poshta makes it: a PDF, shown and printed as it is */
function MarkingDialog({ orders, onClose }: { orders: string[]; onClose: () => void }) {
  const copies = useCopies()
  const q = useMarking(orders, copies && copies('marking100'))
  const frame = useRef<HTMLIFrameElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!q.data) return
    const u = URL.createObjectURL(q.data)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [q.data])
  return (
    <FormDialog
      title={orders.length > 1 ? `Маркування ТТН · ${orders.length}` : 'Маркування ТТН'}
      width={480}
      onClose={onClose}
      action={{
        label: 'Друкувати',
        icon: <Printer />,
        disabled: !url,
        run: async () => {
          frame.current!.contentWindow!.focus()
          frame.current!.contentWindow!.print()
        },
      }}
    >
      {q.isError ? (
        <Note tone="bad">{q.error instanceof ApiError ? q.error.detail : 'Не вдалося отримати маркування'}</Note>
      ) : !url ? (
        <Skeleton className="mx-auto size-[378px]" />
      ) : (
        <iframe ref={frame} title="Маркування ТТН" src={url} className="h-[60vh] w-full rounded-md border" />
      )}
    </FormDialog>
  )
}

/** the samples have no PDF: the label is drawn here */
function LabelsDialog({ orders, onClose }: { orders: string[]; onClose: () => void }) {
  const q = useLabels(orders)
  const copies = useCopies()
  const box = useRef<HTMLDivElement>(null)
  const pages = (q.data ?? []).flatMap((l) => l.shipment.seats.map((_, seat) => ({ l, seat })))
  return (
    <FormDialog
      title={pages.length > 1 ? `Маркування ТТН · ${pages.length}` : 'Маркування ТТН'}
      width={480}
      onClose={onClose}
      action={{ label: 'Друкувати', icon: <Printer />, disabled: !pages.length || !copies, run: async () => printLabels(box.current!.innerHTML.repeat(copies!('marking100'))) }}
    >
      {q.isError ? (
        <Note tone="bad">Не вдалося отримати маркування</Note>
      ) : !q.data ? (
        <Skeleton className="mx-auto size-[378px]" />
      ) : (
        <div className="max-h-[60vh] overflow-y-auto">
          <div ref={box} className="mx-auto flex w-fit flex-col gap-3 [&>.ttn-label]:outline [&>.ttn-label]:-outline-offset-1 [&>.ttn-label]:outline-border">
            {pages.map(({ l, seat }) => (
              <TtnLabel key={`${l.orderNumber}-${seat}`} label={l} seat={seat} />
            ))}
          </div>
        </div>
      )}
    </FormDialog>
  )
}
