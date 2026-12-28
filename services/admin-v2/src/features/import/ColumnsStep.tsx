import type { ReactNode } from 'react'

import { Checkbox } from '@/components/ui/checkbox'
import { MenuField } from '@/features/constructor/view/controls'

import { type ImportField, type Mapping, setColumn } from './columns'
import { type CsvOptions, dataOf, DELIMITER_LABEL, type Delimiter, ENCODING_LABEL, type Encoding, headersOf, type SheetFile } from './file'
import { PlainSelect } from './PlainSelect'

const entries = <T extends string>(labels: Record<T, string>) => [{ items: (Object.entries(labels) as [T, string][]).map(([value, label]) => ({ value, label })) }]
/** the first different values of a column */
const examples = (rows: string[][], i: number) => [...new Set(rows.map((r) => r[i]).filter(Boolean))].slice(0, 4).join(', ')

/** step 2: what every column of the file is; how the file is read — at the right (`children` — settings of the section) */
export function ColumnsStep({ file, fields, mapping, fieldTitle, children, onMapping, onCsv, onSheet, onHeader }: { file: SheetFile; fields: ImportField[]; mapping: Mapping; fieldTitle: string; children?: ReactNode; onMapping: (m: Mapping) => void; onCsv: (csv: CsvOptions) => void; onSheet: (i: number) => void; onHeader: (on: boolean) => void }) {
  const data = dataOf(file)
  const options = fields.map((f) => ({ value: f.key, label: f.label }))
  const { csv } = file
  return (
    <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_320px] phone:grid-cols-1 items-start gap-4">
      <section aria-label="Колонки файлу" className="flex max-h-full min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
        <div className="min-h-0 overflow-auto">
          <table className="tbl w-full table-fixed border-collapse text-sm">
            <colgroup>
              <col style={{ width: 200 }} />
              <col />
              <col style={{ width: 300 }} />
            </colgroup>
            <thead>
              <tr>
                {['Колонка у файлі', 'Значення', fieldTitle].map((h) => (
                  <th key={h} className="sticky top-0 z-[1] h-10 border-b bg-muted px-3 text-left text-[13px] font-medium text-muted-foreground">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {headersOf(file).map((h, i) => (
                <tr key={i} className="h-12 [&>td]:border-b [&>td]:px-3 [&>td]:py-1">
                  <td className="truncate font-semibold" title={h}>
                    {h}
                  </td>
                  <td className="truncate font-mono text-[13px] text-muted-foreground">{examples(data, i)}</td>
                  <td>
                    <PlainSelect label={`Поле для колонки «${h}»`} value={mapping[i] ?? null} options={options} none="Не імпортувати" onChange={(v) => onMapping(setColumn(mapping, i, v))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="overflow-hidden rounded-lg border bg-card">
        <div className="card-head">
          <h2 className="m-0 truncate text-sm font-semibold" title={file.name}>
            {file.name}
          </h2>
        </div>
        <div className="flex flex-col gap-3 p-4">
          {children}
          {file.sheets && file.sheets.length > 1 && <MenuField label="Аркуш" value={String(file.sheet)} groups={[{ items: file.sheets.map((s, i) => ({ value: String(i), label: s.name })) }]} onChange={(v) => v && onSheet(Number(v))} />}
          {csv && (
            <>
              <MenuField label="Роздільник" value={csv.delimiter} groups={entries(DELIMITER_LABEL)} onChange={(v) => v && onCsv({ ...csv, delimiter: v as Delimiter })} />
              <MenuField label="Кодування" value={csv.encoding} groups={entries(ENCODING_LABEL)} onChange={(v) => v && onCsv({ ...csv, encoding: v as Encoding })} />
            </>
          )}
          <label className="mt-1 flex cursor-pointer items-center gap-2.5 text-sm">
            <Checkbox checked={file.header} onCheckedChange={(v) => onHeader(v === true)} />
            Перший рядок — заголовки
          </label>
        </div>
      </section>
    </div>
  )
}
