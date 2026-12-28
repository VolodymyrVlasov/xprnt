import { FileCheck, Grip, LayoutGrid, LoaderCircle, Plus, Rows3, SlidersHorizontal, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useCurrentUser } from '@/features/auth/authStore'
import { useDesignSettings } from '@/features/designer/api'
import { SettingsTabs } from '@/features/system/SettingsTabs'
import { formatDateTime } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { askModule, useAddModule, useCheckModule, useModules, useRemoveModule, useSaveModule } from './api'
import { ParamFields } from './ParamFields'
import { defaultsOf, type ModuleManifest, type ModulePlace, type ModuleStatus, type SystemModule } from './types'

const PLACES: { place: ModulePlace; title: string; icon: typeof Grip }[] = [
  { place: 'image', title: 'Обробка зображення', icon: Grip },
  { place: 'preflight', title: 'Префлайт', icon: FileCheck },
  { place: 'imposition', title: 'Імпозинг', icon: LayoutGrid },
  { place: 'roll', title: 'Розкладка рулону', icon: Rows3 },
]
const STATUS: Record<ModuleStatus, { label: string; className: string }> = {
  works: { label: 'Працює', className: 'bg-success-soft text-success' },
  off: { label: 'Вимкнено', className: 'bg-muted text-muted-foreground' },
  silent: { label: 'Не відповідає', className: 'bg-destructive/10 text-destructive' },
}
const failed = (e: unknown) => toast.error((e as Error).message)

/** Система → Налаштування → «Модулі» (Pd-Set-Modules, Pd-Set-Module-Add): programs that work on files at their places. */
export function ModulesPage() {
  usePageTitle('Модулі')
  if (useCurrentUser().role.role !== 'admin') return <ForbiddenPage />
  return <Modules />
}

function Modules() {
  const list = useModules()
  const save = useSaveModule()
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const open = list.data?.find((m) => m.id === openId) ?? list.data?.[0]
  const toggle = (m: SystemModule, enabled: boolean) => {
    const other = enabled && m.place !== 'image' ? list.data?.find((x) => x.place === m.place && x.enabled && x.id !== m.id) : undefined
    save.mutate({ id: m.id, enabled }, { onSuccess: () => other && toast.info(`«${other.name}» вимкнено`, { description: 'На цьому місці працює один модуль' }), onError: failed })
  }
  return (
    <div className="flex flex-col gap-5 pb-6">
      <div>
        <Button onClick={() => setAdding(true)}>
          <Plus />
          Підключити модуль
        </Button>
      </div>
      <SettingsTabs value="modules" />
      {list.isError ? (
        <div className="flex items-center gap-3">
          <span className="text-destructive">Не вдалося завантажити модулі</span>
          <Button variant="outline" onClick={() => void list.refetch()}>
            Спробувати ще раз
          </Button>
        </div>
      ) : !list.data ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] phone:grid-cols-1 items-start gap-4">
          <div className="flex flex-col gap-4">
            {PLACES.map(({ place, title, icon: Icon }) => (
              <section key={place} aria-label={title} className="overflow-hidden rounded-lg border bg-card">
                <h2 className="card-head m-0 text-sm font-semibold">{title}</h2>
                {list.data
                  .filter((m) => m.place === place)
                  .map((m) => (
                    <div key={m.id} className={cn('flex min-h-16 items-center gap-3 border-t px-4 py-2 first-of-type:border-t-0', m === open && 'bg-accent/60')}>
                      <span className="grid size-7 flex-none place-items-center rounded-md bg-muted text-muted-foreground">
                        <Icon className="size-4" />
                      </span>
                      <button type="button" aria-pressed={m === open} onClick={() => setOpenId(m.id)} className="flex min-w-0 flex-1 cursor-pointer flex-col border-none bg-transparent p-0 text-left">
                        <span className="truncate font-medium">{m.name}</span>
                        <span className="truncate text-xs text-muted-foreground">{m.source || 'Не підключено'}</span>
                      </button>
                      <span className="num text-xs text-muted-foreground">{m.version}</span>
                      <Badge className={cn('rounded-sm', STATUS[m.status].className)}>{STATUS[m.status].label}</Badge>
                      <Switch checked={m.enabled} disabled={!m.source || save.isPending} aria-label={m.name} onCheckedChange={(v) => toggle(m, v)} />
                      <Button variant="ghost" size="icon" aria-label={`Параметри: ${m.name}`} title="Параметри" onClick={() => setOpenId(m.id)}>
                        <SlidersHorizontal />
                      </Button>
                    </div>
                  ))}
                {!list.data.some((m) => m.place === place) && <p className="m-0 px-4 py-3 text-muted-foreground">Не підключено</p>}
              </section>
            ))}
          </div>
          {open && <ModuleCard key={open.id} m={open} onConnect={() => setAdding(true)} />}
        </div>
      )}
      {adding && <AddModule onClose={() => setAdding(false)} onAdded={(m) => (setAdding(false), setOpenId(m.id))} />}
    </div>
  )
}

function ModuleCard({ m, onConnect }: { m: SystemModule; onConnect: () => void }) {
  const colors = useDesignSettings().data?.colors ?? []
  const save = useSaveModule()
  const check = useCheckModule()
  const remove = useRemoveModule()
  const [values, setValues] = useState(m.values)
  const facts: [string, string][] = [
    ['Джерело', m.source || 'Не підключено'],
    ['Версія', m.version || '—'],
    ['Остання перевірка', m.checkedAt ? formatDateTime(m.checkedAt) : '—'],
  ]
  return (
    <section aria-label={m.name} className="overflow-hidden rounded-lg border bg-card">
      <div className="card-head">
        <h2 className="m-0 min-w-0 flex-1 truncate text-sm font-semibold">{m.name}</h2>
        {!m.builtin && m.source && (
          <Button variant="ghost" size="icon-sm" aria-label="Прибрати модуль" title="Прибрати модуль" disabled={remove.isPending} onClick={() => remove.mutate(m.id, { onSuccess: () => toast.success(`«${m.name}» прибрано`), onError: failed })}>
            <Trash2 />
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-4 p-4">
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="num m-0 text-right break-words">{v}</dd>
            </div>
          ))}
        </dl>
        {m.params.length > 0 && (
          <>
            <h3 className="m-0 text-sm font-semibold">Типові значення</h3>
            <ParamFields params={m.params} values={values} colors={colors} onChange={setValues} />
          </>
        )}
        {m.source ? (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" disabled={check.isPending} onClick={() => check.mutate(m.id, { onSuccess: (r) => (r.status === 'silent' ? toast.error('Програма не відповідає') : toast.success('Модуль відповідає')), onError: failed })}>
              {check.isPending && <LoaderCircle className="animate-spin" />}
              Перевірити звʼязок
            </Button>
            {m.params.length > 0 && (
              <Button disabled={save.isPending || values === m.values} onClick={() => save.mutate({ id: m.id, values }, { onSuccess: () => toast.success('Типові значення збережено'), onError: failed })}>
                Застосувати
              </Button>
            )}
          </div>
        ) : (
          <Button variant="outline" onClick={onConnect}>
            <Plus />
            Підключити
          </Button>
        )}
      </div>
    </section>
  )
}

const TYPE_NOTE = (p: ModuleManifest['params'][number]) =>
  p.type === 'number' ? `${p.min}–${p.max} ${p.unit}, типово ${p.default}` : p.type === 'select' ? p.options.map((o) => o.label.toLowerCase()).join(', ') : p.type === 'switch' ? (p.default ? 'типово так' : 'типово ні') : 'колір'

function AddModule({ onClose, onAdded }: { onClose: () => void; onAdded: (m: SystemModule) => void }) {
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [found, setFound] = useState<ModuleManifest | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const add = useAddModule()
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
  const place = PLACES.find((p) => p.place === found?.place)?.title.toLowerCase()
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
