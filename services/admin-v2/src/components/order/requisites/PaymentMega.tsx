import { Banknote, Check, CreditCard, Landmark, QrCode, Wallet } from 'lucide-react'

import { cn } from '@/lib/utils'
import type { PaymentMethod } from '@/types'

import { useOrganizations } from './api'
import { PAYMENT_METHODS } from './helpers'
import { MegaTop } from './MegaMenu'
import { IcoTile } from './parts'
import { PAYMENT_LABEL, PAYMENT_SUB } from './types'

const ICON: Record<PaymentMethod, typeof Banknote> = { cash: Banknote, liqpay: CreditCard, monopay: QrCode, bank: Landmark }

/** «Оплата» · new order (Order-New-Mega-Pay): 4 radio tiles + organization of the print shop. No actions yet. */
export function PaymentMega({
  method,
  organizationId,
  onChange,
  editable,
  badge,
  action,
  footer,
  methodAction,
}: {
  method: PaymentMethod | null
  organizationId: string | null
  onChange: (p: { method?: PaymentMethod; organizationId?: string }) => void
  editable: boolean
  /** document: «Очікує оплати» next to the title, «Перевірити оплату» on the right, the totals box */
  badge?: React.ReactNode
  action?: React.ReactNode
  footer?: React.ReactNode
  /** document: small action on a method tile (payment link, QR, invoice) */
  methodAction?: (m: PaymentMethod) => React.ReactNode
}) {
  const orgs = useOrganizations()
  return (
    <>
      <MegaTop
        left={
          <>
            <IcoTile tone="primary">
              <Wallet />
            </IcoTile>
            <span className="text-base leading-6 font-semibold">Оплата</span>
            {badge}
          </>
        }
        right={action}
      />
      <div className="grid grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] gap-6">
        <div className="flex flex-col gap-2">
          <span className="anno">Метод оплати</span>
          <div role="radiogroup" aria-label="Метод оплати" className="grid grid-cols-2 gap-2.5">
            {PAYMENT_METHODS.map((m) => {
              const Icon = ICON[m]
              const on = method === m
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={!editable}
                  onClick={() => onChange({ method: m })}
                  className={cn(
                    'flex cursor-pointer items-center gap-2.5 rounded-[10px] border bg-background p-3 text-left disabled:cursor-default',
                    on && 'border-primary shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_15%,transparent)]',
                  )}
                >
                  <IcoTile tone={on ? 'primary' : 'muted'}>
                    <Icon />
                  </IcoTile>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span>{PAYMENT_LABEL[m]}</span>
                    <span className="text-xs leading-4 text-muted-foreground">{PAYMENT_SUB[m]}</span>
                  </span>
                  {methodAction ? methodAction(m) : on && <Check className="size-4 text-primary" />}
                </button>
              )
            })}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="anno">Організація</span>
          {(orgs.data ?? []).map((o) => {
            const on = organizationId === o.id
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={!editable}
                onClick={() => onChange({ organizationId: o.id })}
                className={cn('flex cursor-pointer items-center gap-2.5 rounded-lg border bg-background px-3 py-2.5 text-left', on && 'border-primary bg-primary/6')}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{o.name}</span>
                  <span className="truncate text-xs leading-4 text-muted-foreground">{o.sub}</span>
                </span>
                {on && <Check className="size-4 text-primary" />}
              </button>
            )
          })}
          {footer}
        </div>
      </div>
    </>
  )
}
