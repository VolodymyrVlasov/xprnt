import { useQueryClient } from '@tanstack/react-query'
import { Check, Image as ImageIcon, Plus, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { formatInt } from '@/lib/format'
import { cn } from '@/lib/utils'

import { designKeys, uploadDesignFile, useDesignFiles } from './api'
import { Caption, IconButton } from './fields'
import type { DesignFile, DesignSettings } from './types'

interface Upload {
  key: string
  name: string
  percent: number
  error: string | null
  abort: AbortController
}

const sizeText = (bytes: number) => `${(bytes / 1_048_576).toLocaleString('uk-UA', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} МБ`

/** Pd-Shirt-File: upload a file or take one uploaded before */
export function FileDialog({ settings, onClose, onAdd }: { settings: DesignSettings; onClose: () => void; onAdd: (f: DesignFile) => void }) {
  const qc = useQueryClient()
  const files = useDesignFiles()
  const [uploads, setUploads] = useState<Upload[]>([])
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const alive = useRef(uploads)
  useEffect(() => {
    alive.current = uploads
  }, [uploads])
  useEffect(() => () => alive.current.forEach((u) => u.abort.abort()), [])

  const list = files.data ?? []
  const picked = list.find((f) => f.id === pickedId)
  const patch = (key: string, p: Partial<Upload>) => setUploads((all) => all.map((u) => (u.key === key ? { ...u, ...p } : u)))
  const drop = (key: string) => setUploads((all) => all.filter((u) => u.key !== key))

  const start = (chosen: FileList | null) => {
    for (const file of chosen ?? []) {
      const key = crypto.randomUUID()
      const abort = new AbortController()
      setUploads((all) => [{ key, name: file.name, percent: 0, error: null, abort }, ...all])
      uploadDesignFile(file, (percent) => patch(key, { percent }), abort.signal)
        .then((f) => {
          qc.setQueryData<DesignFile[]>(designKeys.files, (was) => [f, ...(was ?? []).filter((x) => x.id !== f.id)])
          drop(key)
          setPickedId(f.id)
        })
        .catch((e: Error) => (e.name === 'AbortError' ? drop(key) : patch(key, { error: e.message })))
    }
  }

  const row = 'flex min-h-[52px] items-center gap-2.5 rounded-md px-2'
  const thumb = 'grid size-9 flex-none place-items-center overflow-hidden rounded-sm border bg-background text-muted-foreground'
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[560px] sm:max-w-[560px]">
        <DialogTitle className="text-xl leading-7">Додати зображення</DialogTitle>
        <DialogDescription className="sr-only">Завантажте файл або виберіть завантажений раніше</DialogDescription>
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            start(e.dataTransfer.files)
          }}
          className={cn('flex flex-col items-center gap-3 rounded-lg border-[1.5px] border-dashed border-input px-4 py-7', over && 'border-primary bg-primary/6')}
        >
          <Upload className="size-7 text-muted-foreground" />
          <b className="font-semibold">Перетягніть файл сюди</b>
          <Button variant="outline" onClick={() => input.current?.click()}>
            Вибрати файл
          </Button>
          <span className="text-xs text-muted-foreground">PNG, JPG або PDF, до {settings.files.maxMb} МБ</span>
          <input
            ref={input}
            type="file"
            hidden
            multiple
            aria-label="Файл зображення"
            accept={settings.files.formats.map((f) => `.${f}`).join(',')}
            onChange={(e) => {
              start(e.target.files)
              e.target.value = ''
            }}
          />
        </div>
        {(uploads.length > 0 || list.length > 0) && (
          <div>
            <Caption>Ваші файли</Caption>
            <ul className="-mx-2 my-0 flex max-h-[232px] list-none flex-col gap-0.5 overflow-y-auto p-0">
              {uploads.map((u) => (
                <li key={u.key} className={row}>
                  <span className={thumb}>
                    <ImageIcon className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate">{u.name}</span>
                    {u.error ? (
                      <span role="alert" className="text-xs text-destructive">
                        {u.error}
                      </span>
                    ) : (
                      <span role="progressbar" aria-label={`Завантаження ${u.name}`} aria-valuenow={u.percent} aria-valuemin={0} aria-valuemax={100} className="mt-1 block h-1 overflow-hidden rounded-full bg-border">
                        <i className="block h-full bg-primary transition-[width]" style={{ width: `${u.percent}%` }} />
                      </span>
                    )}
                  </span>
                  {!u.error && <span className="num text-xs text-muted-foreground">{u.percent} %</span>}
                  <IconButton
                    label={u.error ? 'Прибрати файл' : 'Скасувати завантаження'}
                    onClick={() => {
                      u.abort.abort()
                      drop(u.key)
                    }}
                  >
                    <X />
                  </IconButton>
                </li>
              ))}
              {list.map((f) => (
                <li key={f.id}>
                  <button type="button" aria-pressed={f.id === pickedId} onClick={() => setPickedId(f.id)} onDoubleClick={() => onAdd(f)} className={cn(row, 'w-full cursor-pointer border-none bg-transparent text-left hover:bg-accent/60', f.id === pickedId && 'bg-accent hover:bg-accent')}>
                    <span className={thumb}>
                      <img src={f.url} alt="" className="max-h-full max-w-full" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate">{f.name}</span>
                      <span className="num text-xs text-muted-foreground">
                        {f.pxW && f.pxH ? `${formatInt(f.pxW)} × ${formatInt(f.pxH)} px · ` : ''}
                        {sizeText(f.size)}
                      </span>
                    </span>
                    {f.id === pickedId && <Check className="size-4 flex-none text-primary" />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Скасувати
          </Button>
          <Button disabled={!picked} onClick={() => picked && onAdd(picked)}>
            <Plus />
            Додати
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
