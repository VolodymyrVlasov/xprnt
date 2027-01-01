import { Download, LoaderCircle, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { Button } from '@/components/ui/button'
import { useCurrentUser } from '@/features/auth/authStore'
import { type CalcFile, FileError, parseFile } from '@/features/constructor/transfer/model'
import { guessEncoding } from '@/features/import/file'
import { SettingsTabs } from '@/features/system/SettingsTabs'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'

import { type Config, ConfigError, parseConfig, SAMPLE } from './format'
import { type Line, type Part, run, type Status } from './run'

const PARTS: Part[] = ['Компанії', 'Обладнання', 'Групи', 'Номенклатура', 'Клієнти', 'Калькулятори']
const STATUS: Record<Status, [check: string, done: string]> = { new: ['Нове', 'Додано'], exists: ['Вже є', 'Вже є'], error: ['Помилка', 'Не додано'] }

interface Opened {
  names: string[]
  config: Config
  calculators: CalcFile[]
  problems: string[]
}

async function open(files: File[]): Promise<Opened> {
  const out: Opened = { names: [], config: parseConfig('[КОМПАНІЇ]'), calculators: [], problems: [] }
  let configs = 0
  for (const f of files) {
    const bytes = new Uint8Array(await f.arrayBuffer())
    const text = new TextDecoder(guessEncoding(bytes)).decode(bytes)
    try {
      if (/\.json$/i.test(f.name)) out.calculators.push(parseFile(text))
      else {
        out.config = parseConfig(text)
        configs++
      }
      out.names.push(f.name)
    } catch (e) {
      out.problems.push(`${f.name}: ${e instanceof FileError || e instanceof ConfigError ? e.message : 'не вдалося прочитати'}`)
    }
  }
  if (configs > 1) out.problems.push('Виберіть один файл конфігурації')
  return out
}

function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** /system/settings/import-config: the base configuration of a new installation from a text file and calculator files */
export function ConfigImportPage() {
  const role = useCurrentUser().role.role
  return role === 'admin' ? <Screen /> : <ForbiddenPage />
}

function Screen() {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [opened, setOpened] = useState<Opened | null>(null)
  const [lines, setLines] = useState<Line[] | null>(null)
  const [done, setDone] = useState(false)
  /** rows passed; null — nothing is running */
  const [busy, setBusy] = useState<number | null>(null)

  const pass = async (o: Opened, dry: boolean) => {
    setBusy(0)
    try {
      setLines(await run(o.config, o.calculators, { dry, onProgress: setBusy }))
      setDone(!dry)
      if (!dry) {
        await qc.invalidateQueries()
        toast.success('Імпорт завершено')
      }
    } catch (e) {
      toast.error(dry ? 'Не вдалося перевірити' : 'Імпорт перервано', { description: e instanceof ApiError ? e.detail : undefined })
    }
    setBusy(null)
  }
  const choose = async (list: FileList | null) => {
    const files = [...(list ?? [])]
    if (input.current) input.current.value = ''
    if (!files.length) return
    const o = await open(files)
    setOpened(o)
    setLines(null)
    setDone(false)
    if (!o.problems.length) await pass(o, true)
  }
  const added = lines?.filter((l) => l.status === 'new').length ?? 0

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <SettingsTabs value="config" />
      <div className="flex flex-none flex-wrap items-center gap-2">
        <Button size="main" disabled={busy !== null || done || !added} onClick={() => opened && void pass(opened, false)}>
          {busy !== null ? <LoaderCircle className="animate-spin" /> : <Upload />}
          {busy !== null ? `Рядків: ${busy}` : added && !done ? `Імпортувати ${added}` : 'Імпортувати'}
        </Button>
        <Button variant="outline" disabled={busy !== null} onClick={() => input.current?.click()}>
          Вибрати файли
        </Button>
        <Button variant="ghost" className="ml-auto" onClick={() => save('bazova-konfiguraciya-zrazok.txt', SAMPLE)}>
          <Download />
          Зразок
        </Button>
        <input ref={input} type="file" hidden multiple accept=".txt,.csv,.json" aria-label="Файли конфігурації" onChange={(e) => void choose(e.target.files)} />
      </div>
      <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card">
        <div className="card-head">
          <h2 className="m-0 text-sm font-semibold">{done ? 'Звіт' : 'Перевірка'}</h2>
          <span className="num ml-auto truncate text-xs text-muted-foreground">{opened?.names.join(', ')}</span>
        </div>
        <div className="min-h-0 overflow-auto">
          {!opened && <p className="m-0 p-4 text-[13px] text-muted-foreground">Виберіть разом txt конфігурації та файли калькуляторів .xprnt.json. Наявне не змінюється.</p>}
          {opened?.problems.map((p) => (
            <p key={p} role="alert" className="m-0 border-b px-4 py-2.5 text-[13px] text-destructive">
              {p}
            </p>
          ))}
          {lines &&
            PARTS.map((part) => {
              const own = lines.filter((l) => l.part === part)
              if (!own.length) return null
              const count = (s: Status) => own.filter((l) => l.status === s).length
              return (
                <details key={part} open={count('error') > 0} className="border-b last:border-b-0">
                  <summary className="num flex h-11 cursor-pointer items-center gap-3 px-4 text-[13px]">
                    <b className="min-w-32 font-semibold">{part}</b>
                    {(['new', 'exists', 'error'] as const).map(
                      (s) =>
                        count(s) > 0 && (
                          <span key={s} className={cn(s === 'error' ? 'text-destructive' : s === 'exists' && 'text-muted-foreground')}>
                            {STATUS[s][done ? 1 : 0]}: {count(s)}
                          </span>
                        ),
                    )}
                  </summary>
                  {own.map((l, i) => (
                    <div key={i} className="flex min-h-9 flex-wrap items-center gap-x-3 border-t px-4 py-1 text-[13px]">
                      <span className="min-w-0 flex-1 truncate">{l.name}</span>
                      <span className="text-xs text-muted-foreground">{l.note}</span>
                      <span className={cn('w-20 text-right text-xs', l.status === 'error' ? 'text-destructive' : 'text-muted-foreground')}>{STATUS[l.status][done ? 1 : 0]}</span>
                    </div>
                  ))}
                </details>
              )
            })}
        </div>
      </section>
    </div>
  )
}
