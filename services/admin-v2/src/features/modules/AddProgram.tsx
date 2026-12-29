import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import { askModule, useAddProgram } from './api'
import { defaultsOf, type FileProgram, type ModuleManifest, type ModulePlace } from './types'

const PLACE: Record<ModulePlace, string> = { image: 'обробка зображення', preflight: 'префлайт', imposition: 'імпозинг', roll: 'розкладка рулону' }
const failed = (e: unknown) => toast.error((e as Error).message)

const TYPE_NOTE = (p: ModuleManifest['params'][number]) =>
  p.type === 'number' ? `${p.min}–${p.max} ${p.unit}, типово ${p.default}` : p.type === 'select' ? p.options.map((o) => o.label.toLowerCase()).join(', ') : p.type === 'switch' ? (p.default ? 'типово так' : 'типово ні') : 'колір'

/** «Підключити модуль» (Pd-Set-Module-Add): an own program for files by its address */
export function AddProgram({ onClose, onAdded }: { onClose: () => void; onAdded: (m: FileProgram) => void }) {
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [found, setFound] = useState<ModuleManifest | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const add = useAddProgram()
  const ask = async () => {
    setAsking(true)
    setProblem(null)
    try {
      setFound(await askModule({ url: url.trim(), key }))
    } catch (e) {
      setFound(null)
      setProblem((e as Error).message)
    } finally {
      setAsking(false)
    }
  }
  const place = found && PLACE[found.place]
  const defaults = found && defaultsOf(found.params)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Підключити модуль</DialogTitle>
          <DialogDescription className="sr-only">Адреса програми й ключ доступу</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}
          onSubmit={(e) => {
            e.preventDefault()
            if (url.trim() && !asking) void ask()
          }}
        >
          <div className="flex items-end gap-2">
            <Field label="Адреса" className="flex-1">
              <Input autoFocus aria-label="Адреса" aria-invalid={problem !== null || undefined} aria-describedby={problem ? 'module-problem' : undefined} value={url} onChange={(e) => (setUrl(e.target.value), setFound(null), setProblem(null))} placeholder="http://192.168.1.20:8090" />
            </Field>
            <Button type="submit" variant="outline" className="h-10" disabled={!url.trim() || asking}>
              {asking && <LoaderCircle className="animate-spin" />}
              Перевірити
            </Button>
          </div>
          {problem && (
            <p id="module-problem" role="alert" className="-mt-2 mb-0 text-[13px] text-destructive">
              {problem}
            </p>
          )}
          <Field label="Ключ доступу">
            <Input type="password" autoComplete="off" aria-label="Ключ доступу" value={key} onChange={(e) => setKey(e.target.value)} />
          </Field>
        </form>
        {found && defaults && (
          <section aria-label={found.name} className="overflow-hidden rounded-lg border">
            <div className="flex flex-col px-4 py-3">
              <b className="font-semibold">{found.name}</b>
              <span className="text-[13px] text-muted-foreground">
                Версія {found.version} · {place}
              </span>
            </div>
            {found.params.length > 0 && (
              <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-t px-4 py-3 text-[13px]">
                {found.params.map((p) => (
                  <div key={p.key} className="contents">
                    <dt className="text-muted-foreground">{p.label}</dt>
                    <dd className="num m-0 text-right">{TYPE_NOTE(p)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Скасувати
          </Button>
          <Button
            disabled={!found || add.isPending}
            onClick={() =>
              add.mutate(
                { url: url.trim(), key },
                {
                  onSuccess: (m) => {
                    toast.success(`«${m.name}» підключено`, { description: m.enabled ? undefined : 'Місце зайняте, тому модуль вимкнено' })
                    onAdded(m)
                  },
                  onError: failed,
                },
              )
            }
          >
            Підключити
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
