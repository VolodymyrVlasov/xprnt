import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useOrderDoc } from '@/features/order-doc/api'
import { api, ApiError } from '@/lib/api'

import { useCreateEvent } from './api'
import { CommentField, PhotoField } from './EventDialogs'
import { itemMachineIds, useOrderBreakdown } from './orderMachines'
import { type PickedPhoto, uploadPhotos, useRevokeOnUnmount } from './photos'
import type { EquipmentPage } from './types'

const TRIGGER = 'w-full min-w-0 *:data-[slot=select-value]:block *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:truncate'

/**
 * Orders-Breakdown: Виріб (preselected, changeable) · Обладнання (machines of the item's calculation first,
 * then the rest; preselected when there is only one; machines in repair are disabled) · Що сталось · Фото.
 * Creates the event on the machine (→ «Ремонт») and in the order history; the order status does not change.
 */
export function OrderBreakdownDialog() {
  const target = useOrderBreakdown((s) => s.target)
  const close = useOrderBreakdown((s) => s.close)
  return (
    <Dialog open={target !== null} onOpenChange={(v) => !v && close()}>
      <DialogContent className="w-[560px] gap-4 sm:max-w-[560px]" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
        {target && <Body key={`${target.orderRef}:${target.itemId}`} target={target} onClose={close} />}
      </DialogContent>
    </Dialog>
  )
}

function Body({ target, onClose }: { target: { orderRef: string; number: string; itemId: string }; onClose: () => void }) {
  const doc = useOrderDoc(target.orderRef)
  const machines = useQuery({ queryKey: ['equipment-section', 'all-machines'], queryFn: ({ signal }) => api.get<EquipmentPage>('/equipment/items', { limit: 500 }, signal) })
  const create = useCreateEvent()
  const [itemId, setItemId] = useState(target.itemId)
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [comment, setComment] = useState('')
  const [photos, setPhotos] = useState<PickedPhoto[]>([])
  const [error, setError] = useState<{ comment?: string; machine?: string }>({})
  const [busy, setBusy] = useState(false)
  useRevokeOnUnmount(photos)

  const items = doc.data?.items ?? []
  const item = items.find((i) => i.id === itemId)
  const all = machines.data?.items ?? []
  const calcIds = item ? itemMachineIds(item) : []
  const calc = all.filter((m) => calcIds.includes(m.id))
  const rest = all.filter((m) => !calcIds.includes(m.id))
  const usableCalc = calc.filter((m) => m.status === 'working')
  const machineId = picked[itemId] ?? (usableCalc.length === 1 && calc.length === 1 ? usableCalc[0].id : '')
  const machine = all.find((m) => m.id === machineId)

  const submit = async () => {
    const e: typeof error = {}
    if (!machineId) e.machine = 'Виберіть обладнання'
    if (!comment.trim()) e.comment = 'Опишіть, що сталось'
    setError(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      await create.mutateAsync({ equipmentId: machineId, body: { type: 'breakdown', comment: comment.trim(), photoIds: await uploadPhotos(photos), orderId: target.orderRef, orderItemId: itemId } })
      toast.success(`«${machine?.name}» — у ремонті`, { description: `Подію додано в хронологію ${target.number}` })
      onClose()
    } catch (err) {
      toast.error('Подію не створено', { description: err instanceof ApiError ? err.detail : undefined })
    } finally {
      setBusy(false)
    }
  }

  const option = (m: (typeof all)[number]) => (
    <SelectItem key={m.id} value={m.id} disabled={m.status === 'repair'}>
      {m.name}
      {m.status === 'repair' && <span className="text-xs text-muted-foreground"> · в ремонті</span>}
    </SelectItem>
  )

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-xl leading-7">Поломка обладнання · {target.number}</DialogTitle>
        <DialogDescription className="sr-only">Подія «Поломка» із замовлення</DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-2 phone:grid-cols-1 gap-4">
        <Field label="Виріб">
          <Select value={itemId} onValueChange={setItemId}>
            <SelectTrigger className={TRIGGER}>
              <SelectValue placeholder={doc.isLoading ? 'Завантаження…' : undefined} />
            </SelectTrigger>
            <SelectContent>
              {items.map((i) => (
                <SelectItem key={i.id} value={i.id}>
                  {i.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Обладнання" error={error.machine}>
          <Select value={machineId} onValueChange={(v) => setPicked((p) => ({ ...p, [itemId]: v }))}>
            <SelectTrigger className={TRIGGER} aria-invalid={Boolean(error.machine)}>
              <SelectValue placeholder={machines.isLoading ? 'Завантаження…' : 'Виберіть'} />
            </SelectTrigger>
            <SelectContent>
              {calc.length > 0 && <SelectGroup>{calc.map(option)}</SelectGroup>}
              {calc.length > 0 && rest.length > 0 && <SelectSeparator />}
              <SelectGroup>{rest.map(option)}</SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </div>
      <CommentField label="Що сталось" value={comment} onChange={setComment} error={error.comment} />
      <PhotoField photos={photos} onChange={setPhotos} />
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Скасувати
        </Button>
        <Button onClick={() => void submit()} disabled={busy}>
          Створити
        </Button>
      </DialogFooter>
    </>
  )
}
