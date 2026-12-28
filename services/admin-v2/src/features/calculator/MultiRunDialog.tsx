import { useQueries } from '@tanstack/react-query'
import { Check, Copy, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Field, InputWithUnit } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { calculationQuery, draftOf } from '@/features/constructor/api'
import { parseNum } from '@/features/constructor/editor/panels/num'
import type { SourceIndex } from '@/features/constructor/model/sources'
import type { Audience, CalcValues, Product, QuantityParam, SetsParam } from '@/features/constructor/types'
import { formatInt, formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { currentRun, runError, runList, runParam, runsText, uniqueRuns, withRun } from './multiRun'
import { itemName, itemParams, itemQty } from './orderItem'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  product: Product
  ix: SourceIndex
  values: CalcValues
  /** «Вибрати»: the same values with another run */
  onPick: (v: CalcValues) => void
  audience?: Audience
  /** the constructor: the prices of the product as it is on the screen, not as it was saved */
  unsaved?: boolean
}

/** «Кілька тиражів» (Products-Runs, Products-Runs-Add, Calc-Runs). The rows live as long as the calculator of the product. */
export function MultiRunDialog(props: Props) {
  const [added, setAdded] = useState<number[]>([])
  const [removed, setRemoved] = useState<number[]>([])
  const prm = runParam(props.product)
  if (!prm) return null
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-[640px]">
        <Runs
          {...props}
          prm={prm}
          added={added}
          removed={removed}
          onAdd={(n) => {
            setAdded([...added.filter((x) => x !== n), n])
            setRemoved(removed.filter((x) => x !== n))
          }}
          onRemove={(n) => setRemoved([...removed, n])}
        />
      </DialogContent>
    </Dialog>
  )
}

function Runs({ onOpenChange, product, ix, values, onPick, audience = 'admin', unsaved, prm, added, removed, onAdd, onRemove }: Props & { prm: QuantityParam | SetsParam; added: number[]; removed: number[]; onAdd: (n: number) => void; onRemove: (n: number) => void }) {
  const [own, setOwn] = useState('')
  const current = currentRun(prm, values)
  const list = runList(prm, current, added, removed)
  const answers = useQueries({ queries: list.map((n) => calculationQuery(product.id, withRun(prm, values, n), audience, unsaved ? draftOf(product) : undefined)) })
  const runs = uniqueRuns(
    list.map((n, i) => {
      const { data, isPending } = answers[i]
      const ok = data?.total != null
      return { n, isPending, qty: ok ? itemQty(product, withRun(prm, values, n), data) : null, total: ok ? data.total : null, perItem: ok ? data.perItem : null }
    }),
    current,
  )
  const pending = runs.some((r) => r.isPending)
  const name = itemName(product, values, ix)
  const params = itemParams(product, values, ix)
  const n = parseNum(own)
  const error = own.trim() ? runError(prm, n, runs) : null

  const add = () => {
    if (n === null || error) return
    onAdd(n)
    setOwn('')
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(runsText(name, params, runs))
      toast.success('Розрахунок скопійовано', { description: 'Вставте його в чат клієнту' })
    } catch {
      toast.error('Не вдалося скопіювати')
    }
  }

  return (
    <>
      <div className="flex min-w-0 flex-col gap-1 pr-8">
        <DialogTitle className="text-xl leading-7">Кілька тиражів</DialogTitle>
        <span className="font-medium">{name}</span>
        <DialogDescription className="text-xs">{params}</DialogDescription>
      </div>
      <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
        <div className="max-h-[336px] min-h-0 overflow-y-auto">
          <table className="tbl w-full table-fixed border-collapse text-sm">
            <thead className="sticky top-0 z-[1] bg-muted">
              <tr className="h-10 text-[13px] text-muted-foreground [&>th]:px-3 [&>th]:font-medium [&>th]:shadow-[inset_0_-1px_0_var(--border)]">
                <th className="text-left">Тираж</th>
                <th className="w-[130px] text-right">Ціна за шт</th>
                <th className="w-[140px] text-right">Сума</th>
                <th className="w-[132px]" aria-label="Вибір" />
                <th className="w-12" aria-label="Прибрати" />
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => {
                const on = r.n === current
                return (
                  <tr key={r.n} aria-current={on || undefined} className={cn('[&>td]:h-12 [&>td]:border-b [&>td]:px-3', on && 'bg-accent [&>td:first-child]:shadow-[inset_3px_0_0_var(--primary)]')}>
                    <td className="num font-semibold">{formatInt(r.qty ?? r.n)} шт</td>
                    {r.isPending ? (
                      <>
                        <td>
                          <Skeleton className="ml-auto h-4 w-14" />
                        </td>
                        <td>
                          <Skeleton className="ml-auto h-4 w-20" />
                        </td>
                      </>
                    ) : r.total === null || r.perItem === null ? (
                      <td colSpan={2} className="text-right text-destructive">
                        Не вдалося порахувати
                      </td>
                    ) : (
                      <>
                        <td className="num text-right">{formatMoney(r.perItem)}</td>
                        <td className="num text-right font-semibold">{formatMoney(r.total)}</td>
                      </>
                    )}
                    <td>
                      {on ? (
                        <span className="flex h-8 items-center justify-center gap-1.5 text-[13px] font-medium text-primary">
                          <Check className="size-4" />
                          Вибрано
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="w-full"
                          disabled={r.total === null}
                          onClick={() => {
                            onPick(withRun(prm, values, r.n))
                            onOpenChange(false)
                          }}
                        >
                          Вибрати
                        </Button>
                      )}
                    </td>
                    <td className="!px-0">
                      {!on && (
                        <Button size="icon-sm" variant="ghost" aria-label={`Прибрати тираж ${formatInt(r.qty ?? r.n)}`} onClick={() => onRemove(r.n)}>
                          <X />
                        </Button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-none items-start gap-2 border-t px-4 pt-3 pb-4">
          <Field label="Свій тираж" error={error} className="w-[200px]">
            <InputWithUnit unit="шт" className="text-left" value={own} aria-label="Свій тираж" aria-invalid={error ? true : undefined} onChange={(e) => setOwn(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
          </Field>
          <Button variant="outline" className="mt-2 h-10" disabled={n === null || error !== null} onClick={add}>
            <Plus />
            Додати
          </Button>
        </div>
      </section>
      <div className="flex gap-2">
        <Button disabled={pending || !runs.some((r) => r.total !== null)} onClick={() => void copy()}>
          <Copy />
          Скопіювати
        </Button>
        <DialogClose asChild>
          <Button variant="outline">Закрити</Button>
        </DialogClose>
      </div>
    </>
  )
}
