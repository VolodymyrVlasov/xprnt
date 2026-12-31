import { Banknote, Check, CreditCard, Landmark, QrCode, Smartphone, TriangleAlert, Wallet } from 'lucide-react'

import { companyFor, LIMIT_TEXT, takes } from '@/features/companies/model'
import type { Organization } from '@/features/companies/types'
import { usePayModuleOn } from '@/features/modules/api'
import { formatInt } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { PaymentMethod } from '@/types'

import { useOrganizations } from './api'
import { PAYMENT_METHODS } from './helpers'
import { MegaTop } from './MegaMenu'
import { IcoTile } from './parts'
import { PAYMENT_LABEL, PAYMENT_SUB } from './types'

const ICON: Record<PaymentMethod, typeof Banknote> = { cash: Banknote, card: Smartphone, liqpay: CreditCard, monopay: QrCode, bank: Landmark }

/** «Оплата» · new order (Order-New-Mega-Pay): radio tiles + organization of the print shop. No actions yet. */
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
  /** null — the suggested one */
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
  const payOn = usePayModuleOn()
  const list = orgs.data ?? []
  const seller = list.find((o) => o.id === organizationId) ?? companyFor(list, undefined, method)
  // the company and the way of payment go together: the other one follows the click
  const pickMethod = (m: PaymentMethod) => {
    const next = companyFor(list, seller, m)
    onChange({ method: m, ...(next && next.id !== seller?.id && { organizationId: next.id }) })
  }
  const pickOrganization = (o: Organization) => onChange({ organizationId: o.id, ...(method && !takes(o, method) && { method: 'bank' as const }) })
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
      <div className="grid grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] phone:grid-cols-1 gap-6">
        <div className="flex flex-col gap-2">
          <span className="anno">Метод оплати</span>
          <div role="radiogroup" aria-label="Метод оплати" className="grid grid-cols-2 gap-2.5">
            {PAYMENT_METHODS.filter((m) => payOn(m) || m === method).map((m) => {
              const Icon = ICON[m]
              const on = method === m
              // no company of ours has a cash register: the server would refuse this way of payment
              const noOne = list.length > 0 && !list.some((o) => takes(o, m))
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  disabled={!editable || noOne}
                  onClick={() => pickMethod(m)}
                  className={cn(
                    'flex cursor-pointer items-center gap-2.5 rounded-md border bg-background p-3 text-left disabled:cursor-default',
                    on && 'border-primary shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_15%,transparent)]',
                    noOne && 'opacity-60',
                  )}
                >
                  <IcoTile tone={on ? 'primary' : 'muted'}>
                    <Icon />
                  </IcoTile>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span>{PAYMENT_LABEL[m]}</span>
                    <span className="text-xs leading-4 text-muted-foreground">{!payOn(m) ? 'вимкнено' : noOne ? 'жодна компанія не приймає' : PAYMENT_SUB[m]}</span>
                  </span>
                  {methodAction ? methodAction(m) : on && <Check className="size-4 text-primary" />}
                </button>
              )
            })}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="anno">Організація</span>
          {list.map((o) => {
            const on = seller?.id === o.id
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={!editable}
                onClick={() => pickOrganization(o)}
                className={cn('flex cursor-pointer items-center gap-2.5 rounded-lg border bg-background px-3 py-2.5 text-left', on && 'border-primary bg-primary/6')}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{o.name}</span>
                  <span className="truncate text-xs leading-4 text-muted-foreground">{o.sub}</span>
                  {o.limitLeft != null && <span className={cn('num truncate text-xs leading-4', o.limit === 'ok' ? 'text-muted-foreground' : 'text-warning')}>до ліміту {formatInt(Math.round(o.limitLeft))} ₴</span>}
                </span>
                {on && <Check className="size-4 text-primary" />}
              </button>
            )
          })}
          {seller && seller.limit !== 'ok' && (
            <p role="status" className="m-0 flex gap-2 rounded-md bg-warning/10 px-3 py-2 text-[13px] leading-[18px]">
              <TriangleAlert className="mt-px size-4 flex-none text-warning" />
              {seller.name}: {LIMIT_TEXT[seller.limit]}
            </p>
          )}
          {footer}
        </div>
      </div>
    </>
  )
}
