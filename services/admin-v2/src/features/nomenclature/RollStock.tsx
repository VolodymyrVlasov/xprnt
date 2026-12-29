import { Info, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { useBranchScope } from '@/features/branches/scope'
import { attempt } from '@/features/money/form'
import { useStockWrites } from '@/features/stock/api'
import { qtyText, signed, UNIT } from '@/features/stock/model'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'

import { useCloseRoll, useMovements, useRolls } from './api'
import { dmy, nDec, nInt, uah2 } from './format'
import { NomCard } from './parts'
import { TIERS, type PriceVersion, type Roll, type RollStatus } from './types'

const STATUS: Record<RollStatus, string> = { new: 'Новий', open: 'Відкритий', closed: 'Закрито' }

const th = 'px-3 text-left whitespace-nowrap text-muted-foreground'
const td = 'h-[33px] border-b px-3 text-[13px] whitespace-nowrap'

/** Nom-Roll-Stock: «Рулони» (with «Закрити рулон») + «Рух». */
export function StockTab({ itemId, itemName, isRoll, widthIds, rollWasteMm }: { itemId: number; itemName: string; isRoll: boolean; widthIds: string[]; rollWasteMm: number }) {
  const rolls = useRolls(isRoll ? itemId : null)
  const moves = useMovements(itemId)
  const [closing, setClosing] = useState<Roll | null>(null)
  const navigate = useNavigate()
  const { startCount } = useStockWrites()
  const branch = useBranchScope()
  const count = () => attempt('Переоблік не почато')(startCount({ branchId: branch.branchId, scope: 'items', groupIds: [], balanceIds: widthIds.map((w) => `${itemId}:${w}`), showBook: true }), (r) => void navigate(`/stock/counts/${encodeURIComponent(r.id)}`))
  const live = (rolls.data ?? []).filter((r) => r.status !== 'closed').length

  return (
    <div className="flex flex-col gap-4">
      {isRoll && (
        <NomCard
          title={
            <>
              Рулони
              <span className="num inline-flex h-[18px] min-w-5 items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px] font-medium text-muted-foreground">{live}</span>
            </>
          }
          actions={
            <span className="flex items-center gap-1">
              <Button variant="outline" size="sm" onClick={() => void navigate(`/stock/receipts/new?item=${encodeURIComponent(itemName)}&id=${itemId}`)}>
                <Plus />
                Надходження
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void count()}>
                Переоблік
              </Button>
            </span>
          }
          bodyClassName="p-0 gap-0"
        >
          <table className="tbl tbl-sub num w-full border-collapse">
            <thead>
              <tr>
                {['Рулон', 'Ширина', 'Прихід, м', 'Залишок, м.п.', 'Залишок, м²', 'Відкрито', 'Стан', ''].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!rolls.data && (
                <tr>
                  <td colSpan={8} className={td}>
                    <Skeleton className="h-3 w-1/2" />
                  </td>
                </tr>
              )}
              {rolls.data?.length === 0 && (
                <tr>
                  <td colSpan={8} className={cn(td, 'text-muted-foreground')}>
                    Рулонів ще немає
                  </td>
                </tr>
              )}
              {rolls.data?.map((r) => {
                const closed = r.status === 'closed'
                return (
                  <tr key={r.id}>
                    <td className={cn(td, 'mono')}>{r.no}</td>
                    <td className={td}>{r.width} мм</td>
                    <td className={td}>{nInt(r.lengthM)}</td>
                    <td className={cn(td, 'font-semibold')}>{closed ? '—' : nDec(r.restMp, 2)}</td>
                    <td className={td}>{closed ? '—' : nDec((r.restMp * r.width) / 1000, 2)}</td>
                    <td className={td}>{r.openedAt ? dmy(r.openedAt) : '—'}</td>
                    <td className={td}>
                      {r.status === 'open' ? (
                        <span className="inline-flex h-5 items-center rounded-[4px] border px-1.5 text-xs font-medium">{STATUS[r.status]}</span>
                      ) : (
                        <span className={cn('text-xs', closed ? 'text-muted-foreground' : 'font-medium')}>{STATUS[r.status]}</span>
                      )}
                    </td>
                    <td className={cn(td, 'w-[150px] py-0 text-right')}>
                      {r.status === 'open' && (
                        <Button variant="ghost" size="sm" onClick={() => setClosing(r)}>
                          Закрити рулон
                        </Button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </NomCard>
      )}

      <NomCard title="Рух" bodyClassName="p-0 gap-0">
        <table className="tbl tbl-sub num w-full border-collapse">
          <thead>
            <tr>
              {['Дата', 'Документ', ...(isRoll ? ['Рулон'] : []), 'Зміна', isRoll ? 'Залишок рулону' : 'Залишок', 'Хто'].map((h) => (
                <th key={h} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {moves.data?.length === 0 && (
              <tr>
                <td colSpan={6} className={cn(td, 'text-muted-foreground')}>
                  Рухів залишку ще немає
                </td>
              </tr>
            )}
            {moves.data?.map((m) => (
              <tr key={m.id}>
                <td className={td}>{formatDateTime(m.at)}</td>
                <td className={cn(td, 'w-full')}>
                  {m.doc}
                  {m.orderNo && (
                    <>
                      {' · '}
                      <Link to={`/orders/${m.orderNo}`} className="mono text-primary">
                        {m.orderNo}
                      </Link>
                    </>
                  )}
                  {m.note && ` · ${m.note}`}
                </td>
                {isRoll && <td className={cn(td, 'mono')}>{m.rollNo ?? '—'}</td>}
                <td className={cn(td, 'font-semibold')}>{`${signed(m.delta)} ${UNIT[m.unit]}`}</td>
                <td className={td}>{m.rest === null ? '—' : qtyText(m.rest)}</td>
                <td className={td}>{m.who}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </NomCard>

      {closing && <CloseRollDialog roll={closing} itemName={itemName} defaultCoreMm={rollWasteMm} onClose={() => setClosing(null)} />}
    </div>
  )
}

/** Nom-Roll-Close: the whole book balance is written off as roll waste; the actual length on the core is for statistics. */
function CloseRollDialog({ roll, itemName, defaultCoreMm, onClose }: { roll: Roll; itemName: string; defaultCoreMm: number; onClose: () => void }) {
  const close = useCloseRoll()
  const [core, setCore] = useState(String(defaultCoreMm))
  const coreMm = Number(core.replace(/\D/g, ''))
  const bookMm = Math.round(roll.restMp * 1000)
  const diff = Math.abs(bookMm - coreMm)
  const submit = () =>
    close.mutate(
      { id: roll.id, actualCoreMm: coreMm },
      {
        onSuccess: () => {
          toast.success(`Рулон ${roll.no} закрито`, { description: `Списано ${nDec(roll.restMp, 2)} м.п. як відхід рулону` })
          onClose()
        },
        onError: (e) => toast.error('Не вдалося закрити рулон', { description: e.message }),
      },
    )
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="w-[460px] gap-4 sm:max-w-[460px]" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
        <DialogHeader>
          <DialogTitle className="text-xl leading-7">Закрити рулон {roll.no}</DialogTitle>
          <DialogDescription className="sr-only">Закриття рулону</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 text-sm">
          <div className="grid grid-cols-[122px_minmax(0,1fr)] gap-3">
            <span className="text-xs text-muted-foreground">Рулон</span>
            <span>
              {roll.no} · {itemName} · {roll.width} мм
            </span>
          </div>
          <div className="num grid grid-cols-[122px_minmax(0,1fr)] gap-3">
            <span className="text-xs text-muted-foreground">За обліком</span>
            <span>
              {nDec(roll.restMp, 2)} м.п. · {nDec((roll.restMp * roll.width) / 1000, 2)} м²
            </span>
          </div>
        </div>
        <Field label="Фактично на гільзі" className="w-[180px]">
          <InputWithUnit unit="мм" value={core} onChange={(e) => setCore(e.target.value)} />
        </Field>
        <div className="flex gap-2.5 rounded-lg bg-info-soft px-4 py-3 text-sm text-info">
          <Info className="mt-0.5 size-4 flex-none" />
          <span className="num">
            Спишеться {nDec(roll.restMp, 2)} м.п. як відхід рулону. Різниця з фактом — {nInt(diff)} мм.
          </span>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Скасувати
          </Button>
          <Button onClick={submit} disabled={close.isPending || core.trim() === ''}>
            Закрити рулон
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** «Історія цін» — read-only versions of the price. */
export function PriceHistory({ versions }: { versions: PriceVersion[] }) {
  return (
    <NomCard title="Історія цін" bodyClassName="p-0 gap-0">
      <table className="tbl tbl-sub num w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th className={th}>Діє з</th>
            <th className={th}>Собівартість</th>
            {TIERS.map((t) => (
              <th key={t} className={cn(th, 'px-1 text-center')}>
                {t}+
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {versions.map((v, i) => (
            <tr key={v.from} className={cn(i > 0 && 'text-muted-foreground')}>
              <td className={td}>{dmy(v.from)}</td>
              <td className={td}>
                {v.cost && v.costUah !== null ? `${nDec(v.cost.value, 3)} ${v.cost.currency} · ${uah2(v.costUah)}` : '—'}
              </td>
              {v.prices.map((p, k) => (
                <td key={k} className={cn(td, 'px-1 text-center', i === 0 && 'font-semibold')}>
                  {nInt(p)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </NomCard>
  )
}
