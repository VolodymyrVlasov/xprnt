import { Search } from 'lucide-react'
import { useState } from 'react'

import { FilterPanel, FilterSection } from '@/components/shared/FilterPanel'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { formatInt } from '@/lib/format'

import { useEquipStore } from './filters'
import type { Carrier, EquipmentStatus } from './types'

const STATES: { id: EquipmentStatus; label: string }[] = [
  { id: 'working', label: 'Працює' },
  { id: 'repair', label: 'Ремонт' },
]
const CARRIERS: { id: Carrier; label: string }[] = [
  { id: 'sheet', label: 'Листовий' },
  { id: 'roll', label: 'Рулонний' },
]

/** «Фільтри й налаштування» of the equipment journal: Пошук · Стан · Носій (the orders journal panel). */
export function EquipFiltersSidebar({ open, onOpenChange, total, counts }: { open: boolean; onOpenChange: (v: boolean) => void; total: number | undefined; counts: { working: number; repair: number } | undefined }) {
  const { filters: f, setFilters, resetFilters } = useEquipStore()
  const [section, setSection] = useState('search')
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const sum = <T extends string>(all: { id: T; label: string }[], on: T[]) => (on.length === all.length ? 'усі' : all.filter((x) => on.includes(x.id)).map((x) => x.label).join(', ') || 'жодного')
  return (
    <FilterPanel
      context="Обладнання"
      open={open}
      onOpenChange={onOpenChange}
      onReset={resetFilters}
      resetLabel="Скинути"
      showLabel={total === undefined ? 'Показати' : `Показати ${formatInt(total)}`}
      section={section}
      onSectionChange={setSection}
    >
      <FilterSection value="search" title="Пошук" summary={f.q.trim() || '—'} changed={f.q.trim().length >= 2}>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input autoFocus value={f.q} onChange={(e) => setFilters({ q: e.target.value })} placeholder="Назва, коротка назва, опція" className="pl-9" aria-label="Пошук" />
        </div>
      </FilterSection>
      <FilterSection value="state" title="Стан" summary={sum(STATES, f.states)} changed={f.states.length !== STATES.length}>
        {STATES.map((s) => (
          <label key={s.id} className="flex h-9 cursor-pointer items-center gap-2.5 text-sm">
            <Checkbox checked={f.states.includes(s.id)} onCheckedChange={() => setFilters({ states: toggle(f.states, s.id) })} />
            <span className="flex-1">{s.label}</span>
            {counts && <span className="num text-xs text-muted-foreground">{counts[s.id]}</span>}
          </label>
        ))}
      </FilterSection>
      <FilterSection value="carrier" title="Носій" summary={sum(CARRIERS, f.carriers)} changed={f.carriers.length !== CARRIERS.length}>
        {CARRIERS.map((c) => (
          <label key={c.id} className="flex h-9 cursor-pointer items-center gap-2.5 text-sm">
            <Checkbox checked={f.carriers.includes(c.id)} onCheckedChange={() => setFilters({ carriers: toggle(f.carriers, c.id) })} />
            {c.label}
          </label>
        ))}
      </FilterSection>
    </FilterPanel>
  )
}
