import { Check, MapPin } from 'lucide-react'

import { useReady } from '@/features/production/api'
import { ymd } from '@/features/production/model/calendar'
import { whenLabel } from '@/features/production/view'
import { now } from '@/lib/clock'
import { cn } from '@/lib/utils'

import type { OrderItem } from '../types'
import { useBranches } from './api'
import { planItems } from './helpers'
import { MegaTop } from './MegaMenu'
import { IcoTile } from './parts'

/** «Філія» mega-menu (Br-Order): who hands the order over and who makes it. Shown while there are two or more branches. */
export function BranchMega({
  branchId,
  productionBranchId,
  items,
  order,
  onBranch,
  onProduction,
}: {
  branchId: string
  productionBranchId: string
  items: OrderItem[]
  /** number of a saved order: it already has its place in the queue */
  order?: string
  /** missing — it cannot be changed any more */
  onBranch?: (id: string) => void
  onProduction?: (id: string) => void
}) {
  const branches = useBranches().data ?? []
  const ready = useReady(planItems(items), order, { branchId, productionBranchId }).data
  const today = ymd(now())
  const handover = branches.find((b) => b.id === branchId)
  return (
    <>
      <MegaTop
        left={
          <>
            <IcoTile tone="primary">
              <MapPin />
            </IcoTile>
            <span className="text-base leading-6 font-semibold">Філія</span>
          </>
        }
      />
      <div className="grid grid-cols-2 phone:grid-cols-1 gap-6">
        <Choice title="Приймає й видає">
          {branches
            .filter((b) => b.pickup || b.id === branchId)
            .map((b) => (
              <Option key={b.id} name={b.name} sub={b.address || 'адресу не вказано'} on={b.id === branchId} disabled={!onBranch} onPick={() => onBranch?.(b.id)} />
            ))}
        </Choice>
        <Choice title="Виготовляє">
          {branches
            .filter((b) => b.workshop || b.id === productionBranchId)
            .map((b) => {
              const r = ready?.branches.find((x) => x.branchId === b.id)
              const lacks = r?.missing.length ? `немає обладнання: ${r.missing.join(', ')}` : null
              const when = r?.readyAt ? `${b.id === branchId ? 'буде готове' : `буде у філії «${handover?.name ?? ''}»`} ${whenLabel(r.readyAt, today)}` : null
              return <Option key={b.id} name={b.name} sub={lacks ?? when ?? b.address} on={b.id === productionBranchId} disabled={!onProduction || Boolean(lacks)} dim={Boolean(lacks)} onPick={() => onProduction?.(b.id)} />
            })}
        </Choice>
      </div>
    </>
  )
}

const Choice = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div role="radiogroup" aria-label={title} className="flex flex-col gap-2">
    <span className="mb-1 text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">{title}</span>
    {children}
  </div>
)

function Option({ name, sub, on, disabled, dim, onPick }: { name: string; sub: string; on: boolean; disabled: boolean; dim?: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled}
      onClick={() => !on && onPick()}
      className={cn(
        'flex min-h-[52px] cursor-pointer items-center gap-2.5 rounded-md border bg-background px-3 py-2 text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default',
        on ? 'border-primary bg-primary/6' : !disabled && 'hover:bg-accent',
        dim && 'opacity-60',
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{name}</span>
        <span className="num text-xs leading-4 text-muted-foreground">{sub}</span>
      </span>
      {on && <Check className="size-4 flex-none text-primary" />}
    </button>
  )
}
