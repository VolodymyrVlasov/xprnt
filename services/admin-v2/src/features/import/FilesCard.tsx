import { Download, FileSpreadsheet, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { formatInt, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

import { dataOf, FileError, openFile, type SheetFile, toCsv } from './file'

export interface BadFile {
  id: string
  name: string
  error: string
}
export const isBad = (f: SheetFile | BadFile): f is BadFile => 'error' in f

const ROWS: [string, string, string] = ['рядок', 'рядки', 'рядків']

export function download(name: string, rows: (string | number)[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** step 1: files are dropped or chosen; one that cannot be read stays in the list with the reason */
export function FilesCard<F extends SheetFile>({ files, samples, kindOf, onAdd, onRemove }: { files: (F | BadFile)[]; samples: { label: string; onClick: () => void }[]; kindOf: (f: F) => string; onAdd: (f: (SheetFile | BadFile)[]) => void; onRemove: (id: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const add = async (list: FileList | null) => {
    const opened = await Promise.all(
      [...(list ?? [])].map(async (f): Promise<SheetFile | BadFile> => {
        try {
          return await openFile(f.name, new Uint8Array(await f.arrayBuffer()))
        } catch (e) {
          return { id: crypto.randomUUID(), name: f.name, error: e instanceof FileError ? e.message : 'Не вдалося прочитати файл' }
        }
      }),
    )
    if (opened.length) onAdd(opened)
  }
  return (
    <section className="flex-none overflow-hidden rounded-lg border bg-card">
      <div className="card-head">
        <h2 className="m-0 text-sm font-semibold">Файли</h2>
        <div className="ml-auto flex items-center gap-1">
          {samples.map((s) => (
            <Button key={s.label} variant="ghost" size="sm" onClick={s.onClick}>
              <Download />
              {s.label}
            </Button>
          ))}
        </div>
      </div>
      <div className="p-4">
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            void add(e.dataTransfer.files)
          }}
          className={cn('flex flex-col items-center gap-2.5 rounded-lg border-[1.5px] border-dashed border-input px-8 py-11', over && 'border-primary bg-primary/6')}
        >
          <Upload className="size-6 text-muted-foreground" />
          <b className="text-sm font-semibold">Перетягніть файли сюди</b>
          <span className="text-xs text-muted-foreground">CSV або XLSX</span>
          <Button variant="outline" onClick={() => input.current?.click()}>
            Вибрати файли
          </Button>
          <input
            ref={input}
            type="file"
            hidden
            multiple
            accept=".csv,.tsv,.txt,.xlsx"
            aria-label="Файли для імпорту"
            onChange={(e) => {
              void add(e.target.files).then(() => input.current && (input.current.value = ''))
            }}
          />
        </div>
      </div>
      {files.map((f) => (
        <div key={f.id} className="flex min-h-14 items-center gap-3 border-t pr-2 pl-4 text-sm">
          <FileSpreadsheet className="size-[18px] flex-none text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate font-semibold">{f.name}</span>
          {isBad(f) ? (
            <span role="alert" className="text-[13px] text-destructive">
              {f.error}
            </span>
          ) : (
            <>
              <span className="min-w-[68px] rounded-sm bg-muted px-2 py-0.5 text-center text-xs font-medium text-muted-foreground">{kindOf(f)}</span>
              <span className="num min-w-[120px] text-[13px] text-muted-foreground">{formatInt(dataOf(f).length)} {plural(dataOf(f).length, ROWS)}</span>
            </>
          )}
          <Button variant="ghost" size="icon" aria-label={`Прибрати ${f.name}`} title="Прибрати файл" onClick={() => onRemove(f.id)}>
            <X />
          </Button>
        </div>
      ))}
    </section>
  )
}
