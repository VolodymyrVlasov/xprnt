import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Upload } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { PlainSelect } from '@/features/import/PlainSelect'
import { ApiError } from '@/lib/api'
import { plural } from '@/lib/format'

import { fetchSources, productKeys } from '../api'

import { importProduct } from './io'
import { type CalcFile, type Choices, choicesFor, mergeMissing, type RefKind, resolve } from './model'

export interface OpenedFile {
  id: string
  fileName: string
  /** null — the file cannot be read, `error` says why */
  file: CalcFile | null
  error?: string
}

const KIND: Record<RefKind, string> = { group: 'Група', item: 'Позиція', machine: 'Обладнання', option: 'Опція' }
const FORMS: [string, string, string] = ['калькулятор', 'калькулятори', 'калькуляторів']

/** the chosen files, what was not found here and what to put instead; one choice serves all the files */
export function ImportDialog({ opened, onClose }: { opened: OpenedFile[]; onClose: () => void }) {
  const qc = useQueryClient()
  const sources = useQuery({ queryKey: ['products', 'sources', 'import'], queryFn: () => fetchSources(), staleTime: 0, gcTime: 0 })
  const [choices, setChoices] = useState<Choices>({})
  const src = sources.data
  const good = useMemo(() => opened.flatMap((o) => (o.file ? [o.file] : [])), [opened])
  const found = useMemo(() => (src ? opened.map((o) => ({ ...o, resolved: o.file ? resolve(o.file, src, choices) : null })) : []), [opened, src, choices])
  const missing = useMemo(() => mergeMissing(found.map((f) => f.resolved?.missing ?? [])), [found])

  const run = async () => {
    const done: string[] = []
    const failed: string[] = []
    for (const f of found) {
      if (!f.file || !f.resolved) continue
      try {
        done.push(await importProduct(f.file, f.resolved.product))
      } catch (e) {
        failed.push(`${f.file.product.name}: ${e instanceof ApiError ? e.detail : 'помилка'}`)
      }
    }
    await qc.invalidateQueries({ queryKey: productKeys.all })
    if (done.length) toast.success(`Завантажено ${done.length} ${plural(done.length, FORMS)}`, { description: 'Чернетки — перевірте й увімкніть калькулятор' })
    if (failed.length) toast.error(`Не завантажено ${failed.length} ${plural(failed.length, FORMS)}`, { description: failed.slice(0, 3).join('; ') })
    onClose()
  }

  return (
    <FormDialog title="Імпорт калькуляторів" width={760} onClose={onClose} action={{ label: `Завантажити ${good.length}`, icon: <Upload />, disabled: !src || !good.length, run }}>
      {sources.isError && <p className="m-0 text-[13px] text-destructive">Не вдалося отримати номенклатуру й обладнання</p>}
      <div className="max-h-[200px] flex-none overflow-auto rounded-lg border">
        <table className="tbl num w-full table-fixed border-collapse text-[13px]">
          <tbody>
            {(src ? found : opened.map((o) => ({ ...o, resolved: null }))).map((f) => (
              <tr key={f.id} className="h-9 [&>td]:border-b [&>td]:px-3 [&:last-child>td]:border-b-0">
                <td className="truncate font-medium">{f.file?.product.name ?? f.fileName}</td>
                <td className="w-52 text-right">
                  {f.error ? <span className="text-destructive">{f.error}</span> : !f.resolved ? '…' : f.resolved.lost ? <span className="text-destructive">не підставлено: {f.resolved.lost}</span> : <span className="text-muted-foreground">усе знайдено</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {src && missing.length > 0 && (
        <>
          <h3 className="m-0 text-sm font-semibold">Не знайдено в цій системі</h3>
          <div className="min-h-[120px] overflow-auto rounded-lg border">
            <table className="tbl num w-full table-fixed border-collapse text-[13px]">
              <colgroup>
                <col style={{ width: 100 }} />
                <col />
                <col style={{ width: 320 }} />
              </colgroup>
              <thead>
                <tr>
                  {['Що', 'У файлі', 'Замінити на'].map((h) => (
                    <th key={h} className="sticky top-0 z-[1] h-9 border-b bg-muted px-3 text-left font-medium text-muted-foreground">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {missing.map((m) => (
                  <tr key={m.key} className="h-11 [&>td]:border-b [&>td]:px-3 [&:last-child>td]:border-b-0">
                    <td className="text-muted-foreground">{KIND[m.kind]}</td>
                    <td className="truncate" title={m.label}>
                      {m.label}
                    </td>
                    <td>
                      <PlainSelect label={`Замінити «${m.label}»`} value={choices[m.key] ?? null} options={choicesFor(m, src, good, choices)} none="Не підставляти" onChange={(v) => setChoices((c) => ({ ...c, [m.key]: v }))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </FormDialog>
  )
}
