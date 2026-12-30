import { Undo2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { formatDateTime, formatInt } from '@/lib/format'

import { useBafImports, useBafUndo } from './api'
import type { ImportInfo } from './types'

const written = (x: ImportInfo) =>
  [
    ['клієнти', x.clients],
    ['номенклатура', x.items],
    ['замовлення', x.orders],
  ]
    .map(([label, c]) => [label, c as ImportInfo['clients']] as const)
    .filter(([, c]) => c.created + c.updated > 0)
    .map(([label, c]) => `${label} ${formatInt(c.created + c.updated)}`)
    .join(' · ') || 'без змін'

/** earlier imports; the last one may be cancelled while nobody works with its records */
export function ImportsCard() {
  const rows = useBafImports().data ?? []
  const undo = useBafUndo()
  const [asked, setAsked] = useState<ImportInfo | null>(null)
  if (!rows.length) return null
  const run = async (id: string) => {
    try {
      await undo.mutateAsync(id)
      toast.success('Імпорт скасовано')
    } catch (e) {
      toast.error('Не вдалося скасувати імпорт', { description: e instanceof ApiError ? e.detail : undefined })
    }
    setAsked(null)
  }
  return (
    <section aria-label="Попередні імпорти" className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
      <div className="card-head">
        <h2 className="m-0 text-sm font-semibold">Попередні імпорти</h2>
      </div>
      <div className="max-h-56 min-h-0 overflow-auto">
        <table className="tbl num w-full table-fixed border-collapse text-sm">
          <tbody>
            {rows.map((x) => (
              <tr key={x.id} className="h-[52px] [&>td]:border-b [&>td]:px-3">
                <td className="w-[170px]">{formatDateTime(x.at)}</td>
                <td className="w-[180px] truncate">{x.author}</td>
                <td className="truncate" title={x.files.join(', ')}>
                  {written(x)}
                </td>
                <td className="w-[220px] text-right">
                  {x.undoneAt ? (
                    <span className="text-muted-foreground">Скасовано · {formatDateTime(x.undoneAt)}</span>
                  ) : (
                    x.canUndo && (
                      <Button variant="outline" size="sm" onClick={() => setAsked(x)}>
                        <Undo2 />
                        Скасувати імпорт
                      </Button>
                    )
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {asked && (
        <FormDialog title="Скасувати імпорт?" action={{ label: 'Скасувати імпорт', icon: <Undo2 />, destructive: true, run: () => run(asked.id) }} onClose={() => setAsked(null)}>
          <p className="m-0 text-sm">Додані імпортом записи зникнуть, змінені повернуться до попередніх значень. Те, що внесено вручну, лишиться.</p>
        </FormDialog>
      )}
    </section>
  )
}
