import { ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { DefaultMark } from '@/components/ui/field'
import { Grip, NomCard, SortableRows } from '@/features/nomenclature/parts'
import type { FxRates } from '@/features/nomenclature/types'
import { cn } from '@/lib/utils'

import type { DraftErrors, OptionDraft } from './draft'
import { CUT_LABEL, priceRange, sidesLabel } from './optionFormat'
import { OptionPanel } from './OptionPanel'
import type { Carrier } from './types'

const optionKeyOf = (errorKey: string) => (errorKey.startsWith('opt:') ? errorKey.split(':')[1] : null)

/** «Опції» of a machine: the list in priority order (the first is the default); everything else lives in the right panel. */
export function OptionsCard({
  options,
  onChange,
  carrier,
  unit,
  amort,
  fx,
  equipmentId,
  canEdit,
  canSeeFinance,
  canSeePrices,
  errors,
}: {
  options: OptionDraft[]
  onChange: (o: OptionDraft[]) => void
  carrier: Carrier | null
  /** what the machine counts: клік, м… */
  unit: string
  amort: number
  fx: FxRates
  equipmentId: string | null
  canEdit: boolean
  canSeeFinance: boolean
  canSeePrices: boolean
  errors: DraftErrors
}) {
  const [panel, setPanel] = useState<{ key: string; add?: boolean; errors?: DraftErrors } | null>(null)
  const broken = new Set(Object.keys(errors).map(optionKeyOf))

  // saving the card found a mistake in an option: its fields are only in the panel, so open it there
  const [seen, setSeen] = useState(errors)
  if (seen !== errors) {
    setSeen(errors)
    const keys = Object.keys(errors)
    const first = keys.map(optionKeyOf).find(Boolean)
    // card fields go first: they are on the screen
    if (first && keys.every((k) => optionKeyOf(k))) setPanel({ key: first, errors })
  }

  return (
    <NomCard
      title={
        <>
          Опції
          {options.length > 0 && <span className="num inline-flex h-[18px] min-w-5 items-center justify-center rounded-full bg-foreground/8 px-1.5 text-[11px] font-medium text-muted-foreground">{options.length}</span>}
        </>
      }
      bodyClassName="gap-0 p-0"
    >
      <SortableRows ids={options.map((o) => o.key)} onReorder={(keys) => onChange(keys.map((k) => options.find((o) => o.key === k)!))} rowClassName="border-b last:border-b-0">
        {(k, h) => {
          const o = options.find((x) => x.key === k)!
          const about = [
            o.required && 'обовʼязкова',
            !o.required && !o.toggleable && 'не вимикається',
            sidesLabel(o.sides),
            o.cutType && CUT_LABEL[o.cutType],
          ].filter(Boolean)
          return (
            <div className="flex min-h-14 items-stretch">
              <span className="flex w-[34px] flex-none items-center justify-center">{canEdit && options.length > 1 && <Grip h={h} label={`Перемістити «${o.name || 'опцію'}»`} />}</span>
              <button type="button" onClick={() => setPanel({ key: k })} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 border-none bg-transparent py-2 pr-3 pl-1 text-left text-foreground hover:bg-accent">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-1.5">
                    <span className={cn('truncate text-[13px] font-semibold', broken.has(k) && 'text-destructive')}>{o.name || 'Опція без назви'}</span>
                    {k === options[0]?.key && <DefaultMark />}
                  </span>
                  {about.length > 0 && <span className="truncate text-xs text-muted-foreground">{about.join(' · ')}</span>}
                </span>
                {canSeePrices && <span className="num flex-none text-[13px]">{priceRange(o, amort, fx)}</span>}
                <ChevronRight className="size-4 flex-none text-muted-foreground" />
              </button>
            </div>
          )
        }}
      </SortableRows>
      {canEdit && (
        <div className="border-t px-4 py-2">
          <Button variant="ghost" size="sm" className="font-medium text-primary hover:text-primary" onClick={() => setPanel({ key: '', add: true })}>
            <Plus />
            Опція
          </Button>
        </div>
      )}

      {panel && (
        <OptionPanel
          options={options}
          onApply={onChange}
          start={panel}
          onClose={() => setPanel(null)}
          carrier={carrier}
          unit={unit}
          amort={amort}
          fx={fx}
          equipmentId={equipmentId}
          canEdit={canEdit}
          canSeeFinance={canSeeFinance}
          canSeePrices={canSeePrices}
        />
      )}
    </NomCard>
  )
}
