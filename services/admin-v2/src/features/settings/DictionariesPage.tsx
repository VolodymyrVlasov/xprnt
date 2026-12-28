import { GripVertical, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card } from '@/features/money/parts'
import { plural } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { moveItem, useSortableList } from '@/lib/useSortableList'
import { cn } from '@/lib/utils'

import { useDictionaries, useSaveDictionaries } from './api'
import { DICTIONARY_KEYS, DICTIONARY_LABEL, dictionaryError, twin } from './model'
import { SaveBar, SettingsPage } from './SettingsShell'
import type { DictionaryKey, DictionaryRow } from './types'
import { useDraft } from './useDraft'

/** «Налаштування» → «Довідники» (/system/settings/dictionaries, Set-Dictionaries*) */
export function DictionariesPage() {
  usePageTitle('Налаштування: довідники')
  const saved = useDictionaries().data
  const save = useSaveDictionaries()
  const { value: all, dirty, up, reset } = useDraft(saved)
  const [key, setKey] = useState<DictionaryKey>('suppliers')
  return (
    <SettingsPage tab="dictionaries" ready={Boolean(all)} bar={<SaveBar name="Довідники" dirty={dirty} error={Boolean(all && DICTIONARY_KEYS.some((k) => dictionaryError(k, all[k])))} save={() => save(all!)} reset={reset} />}>
      {all && (
        <div className="grid flex-none grid-cols-[360px_minmax(0,1fr)] phone:grid-cols-1 items-start gap-4">
          <Card title="Довідники" className="overflow-hidden">
            <nav aria-label="Довідники" className="divide-y">
              {DICTIONARY_KEYS.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-current={k === key || undefined}
                  onClick={() => setKey(k)}
                  className={cn('flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-4 text-left text-sm outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset', k === key && 'bg-accent font-medium shadow-[inset_3px_0_0_var(--primary)]')}
                >
                  {DICTIONARY_LABEL[k]}
                  <span className={cn('num text-[13px] font-normal', dictionaryError(k, all[k]) ? 'text-destructive' : 'text-muted-foreground')}>{all[k].length}</span>
                </button>
              ))}
            </nav>
          </Card>
          <Rows key={key} id={key} rows={all[key]} onChange={(f) => up((v) => ({ ...v, [key]: f(v[key]) }))} />
        </div>
      )}
    </SettingsPage>
  )
}

function Rows({ id, rows, onChange }: { id: DictionaryKey; rows: DictionaryRow[]; onChange: (f: (rows: DictionaryRow[]) => DictionaryRow[]) => void }) {
  const [added, setAdded] = useState<string | null>(null)
  const sortable = useSortableList<string>({
    ids: rows.map((r) => r.id),
    label: (x) => rows.find((r) => r.id === x)?.name ?? '',
    onMove: (x, to) => onChange((l) => moveItem(l, (r) => r.id === x, to)),
  })
  const add = () => {
    const row = { id: crypto.randomUUID(), name: '', used: 0 }
    setAdded(row.id)
    onChange((l) => [...l, row])
  }
  return (
    <Card
      title={DICTIONARY_LABEL[id]}
      actions={
        <Button size="sm" variant="outline" onClick={add}>
          <Plus />
          Додати
        </Button>
      }
    >
      <ul className="m-0 list-none divide-y p-0">
        {rows.map((r) => {
          const wrong = !r.name.trim() || twin(rows, r)
          const { draggable: _d, onDragStart, ...drop } = sortable.itemProps(r.id)
          return (
            <li key={r.id} {...drop} className={cn('flex min-h-14 items-center gap-3 px-4', sortable.isDragging(r.id) && 'opacity-50', sortable.isOver(r.id) && 'shadow-[inset_0_2px_0_var(--primary)]')}>
              {/* only the handle is dragged: text in the field can be selected */}
              <button type="button" draggable onDragStart={onDragStart} {...sortable.handleProps(r.id)} className={cn('flex-none cursor-grab rounded-sm text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', sortable.isGrabbed(r.id) && 'text-primary')}>
                <GripVertical className="size-4" />
              </button>
              <Input autoFocus={r.id === added} aria-label="Назва" aria-invalid={wrong || undefined} maxLength={80} value={r.name} onChange={(e) => onChange((l) => l.map((x) => (x.id === r.id ? { ...x, name: e.target.value } : x)))} />
              {id === 'suppliers' && <span className="num w-24 flex-none text-right text-[13px] text-muted-foreground">{r.used ? `${r.used} ${plural(r.used, ['позиція', 'позиції', 'позицій'])}` : ''}</span>}
              <Button size="icon-sm" variant="ghost" aria-label={`Видалити: ${r.name}`} disabled={r.used > 0 || (id !== 'suppliers' && rows.length === 1)} onClick={() => onChange((l) => l.filter((x) => x.id !== r.id))}>
                <Trash2 />
              </Button>
            </li>
          )
        })}
      </ul>
      <span className="sr-only" role="status">
        {sortable.announce}
      </span>
    </Card>
  )
}
