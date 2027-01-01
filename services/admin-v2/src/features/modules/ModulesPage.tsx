import { ArrowLeft, CircleAlert, CircleHelp, LoaderCircle, Plus, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { StateBlock } from '@/components/shared/StateBlock'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useCurrentUser } from '@/features/auth/authStore'
import { attempt } from '@/features/money/form'
import { Card, Chip } from '@/features/money/parts'
import type { ServiceId } from '@/features/money/types'
import { formatDateTime } from '@/lib/format'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { AddProgram } from './AddProgram'
import { AiCard, AiLog } from './AiCard'
import { useCheckModule, useModuleOn, useModules, useSwitchModule } from './api'
import { ChannelCard } from './ChannelCard'
import { GROUPS, MODULE_STATE, modulePath, type SystemModule } from './contract'
import { DeliveryCard } from './DeliveryCard'
import { EdoCard, KeyCard } from './KeyCards'
import { BarSlot, EmptyBar } from './ModuleBar'
import { MoneyConnections, ReceiptRules, StatementRules } from './MoneyCards'
import { ProgramCard } from './ProgramCard'
import { SwitchOff } from './SwitchOff'

/** Система → «Модулі» (/system/modules/:id, Mod-*): every service in one place — connection, switch, settings. */
export function ModulesPage() {
  usePageTitle('Модулі')
  if (useCurrentUser().role.role !== 'admin') return <ForbiddenPage />
  return <Modules />
}

const StateChip = ({ m }: { m: SystemModule }) => <Chip className={MODULE_STATE[m.state].className}>{MODULE_STATE[m.state].label}</Chip>

function Modules() {
  const { id } = useParams()
  const navigate = useNavigate()
  const list = useModules()
  const change = useSwitchModule()
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [adding, setAdding] = useState(false)
  const [off, setOff] = useState<SystemModule | null>(null)
  const open = list.data?.find((m) => m.id === id) ?? list.data?.[0]

  const toggle = (m: SystemModule, enabled: boolean) => {
    if (!enabled) return setOff(m)
    // files are checked and laid out by one program; several effects of an image live together
    const other = m.type === 'file' && m.program.place !== 'image' ? list.data?.find((x) => x.type === 'file' && x.program.place === m.program.place && x.enabled) : undefined
    void attempt('Не ввімкнено')(change.mutateAsync({ id: m.id, enabled }), () => other && toast.info(`«${other.name}» вимкнено`, { description: 'На цьому місці працює один модуль' }))
  }
  const toggleOf = (m: SystemModule) => <Switch checked={m.enabled} disabled={m.state === 'none' || change.isPending} aria-label={m.name} onCheckedChange={(v) => toggle(m, v)} />

  if (list.isError)
    return (
      <StateBlock tone="error" icon={<CircleAlert />} title="Не вдалося завантажити модулі">
        <Button onClick={() => void list.refetch()}>
          <RefreshCw />
          Спробувати ще раз
        </Button>
      </StateBlock>
    )
  return (
    <BarSlot.Provider value={slot}>
      <div className="flex flex-none flex-wrap items-center gap-2">
        {id && (
          <Button variant="ghost" size="icon" aria-label="До списку" className="hidden phone:inline-flex" onClick={() => void navigate('/system/modules')}>
            <ArrowLeft />
          </Button>
        )}
        <div ref={setSlot} className={cn('contents', !id && 'phone:hidden')} />
        <Button size="main" variant="outline" className={cn(id && 'phone:hidden')} onClick={() => setAdding(true)}>
          <Plus />
          Підключити модуль
        </Button>
        {open && open.type !== 'file' && (
          <Button variant="ghost" className={cn('ml-auto', !id && 'phone:hidden')} asChild>
            <Link to={`/help/Mod-${open.id}`} className="text-foreground no-underline">
              <CircleHelp />
              Як налаштувати
            </Link>
          </Button>
        )}
      </div>
      {!list.data || !open ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[380px_minmax(0,1fr)] gap-4 phone:block phone:min-h-fit">
          <nav aria-label="Модулі" className={cn('flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card', id && 'phone:hidden')}>
            <h2 className="m-0 flex h-10 flex-none items-center border-b bg-muted px-4 text-sm font-semibold phone:hidden">Модулі</h2>
            <div className="min-h-0 flex-1 overflow-auto pb-2">
              {GROUPS.map((g) => (
                <section key={g.title} aria-label={g.title}>
                  <h3 className="m-0 px-4 pt-3 pb-1 text-xs font-medium text-muted-foreground">{g.title}</h3>
                  {list.data
                    .filter((m) => g.types.includes(m.type))
                    .map((m) => (
                      <div key={m.id} className={cn('relative flex min-h-11 items-center gap-2.5 px-4 hover:bg-accent/60', m === open && 'bg-accent shadow-[inset_3px_0_0_var(--primary)] phone:bg-transparent phone:shadow-none')}>
                        {/* the link covers the row, the switch is over it */}
                        <Link to={modulePath(m.id)} aria-current={m === open ? 'page' : undefined} className="min-w-0 flex-1 truncate text-sm font-medium text-foreground no-underline outline-none after:absolute after:inset-0 focus-visible:underline">
                          {m.name}
                        </Link>
                        <StateChip m={m} />
                        <span className="relative flex">{toggleOf(m)}</span>
                      </div>
                    ))}
                </section>
              ))}
            </div>
          </nav>
          <div className={cn('flex min-h-0 flex-col gap-4 overflow-auto', !id && 'phone:hidden')}>
            <Head m={open} toggle={toggleOf(open)} />
            <Settings key={open.id} m={open} onConnect={() => setAdding(true)} onRemoved={() => void navigate('/system/modules', { replace: true })} />
            {/* only information: plain text, nothing here is set up */}
            {open.places.length > 0 && (
              <section aria-labelledby="module-places" className="flex-none px-1 text-[13px] leading-5 text-muted-foreground">
                <h3 id="module-places" className="m-0 text-[13px] font-medium">Де працює</h3>
                <ul className="m-0 mt-1 list-disc pl-5">
                  {open.places.map((p) => (
                    <li key={p.section}>
                      {p.section}: {p.adds}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {open.type === 'ai' && <AiLog />}
          </div>
        </div>
      )}
      {adding && <AddProgram onClose={() => setAdding(false)} onAdded={(p) => (setAdding(false), void navigate(modulePath(p.id)))} />}
      {off && <SwitchOff m={off} onClose={() => setOff(null)} />}
    </BarSlot.Provider>
  )
}

function Head({ m, toggle }: { m: SystemModule; toggle: React.ReactNode }) {
  const check = useCheckModule()
  return (
    <div className="flex min-h-9 flex-none items-center gap-3 phone:flex-wrap">
      <h2 className="m-0 text-base font-semibold">{m.name}</h2>
      <StateChip m={m} />
      <span className="num min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{m.checkedAt && `Перевірено ${formatDateTime(m.checkedAt)}`}</span>
      {/* the terminal and the import have nothing to ask */}
      {!(m.type === 'payment' && m.confirm === 'manual') && m.type !== 'import' && (
        <Button variant="outline" className="phone:order-last phone:w-full" disabled={m.state === 'none' || check.isPending} onClick={() => void attempt('Не перевірено')(check.mutateAsync(m.id), (r) => (r.ok ? toast.success(`${m.name}: звʼязок є`) : toast.error(`${m.name} не відповідає`, { description: r.text })))}>
          {check.isPending ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}
          Перевірити звʼязок
        </Button>
      )}
      {toggle}
    </div>
  )
}

/** the type of a module decides what is set up */
function Settings({ m, onConnect, onRemoved }: { m: SystemModule; onConnect: () => void; onRemoved: () => void }) {
  switch (m.type) {
    case 'fiscal':
      return (
        <>
          <MoneyConnections service="prro" />
          <ReceiptRules />
        </>
      )
    case 'payment':
      return (
        <>
          <EmptyBar />
          {m.method === 'card' ? <TerminalCard /> : <MoneyConnections service={m.method satisfies ServiceId} />}
        </>
      )
    case 'bankFeed':
      return (
        <>
          <MoneyConnections service={m.bank} />
          <StatementRules bank={m.bank} />
        </>
      )
    case 'delivery':
      return <DeliveryCard />
    case 'channel':
      return (
        <>
          <EmptyBar />
          {m.channel === 'sms' ? <KeyCard id="sms" /> : <ChannelCard channel={m.channel} />}
        </>
      )
    case 'documents':
      return (
        <>
          <EmptyBar />
          <EdoCard />
        </>
      )
    case 'ai':
      return <AiCard />
    case 'file':
      return <ProgramCard p={m.program} onConnect={onConnect} onRemoved={onRemoved} />
    case 'import':
      return (
        <>
          <EmptyBar />
          <ImportCard on={m.enabled} />
        </>
      )
    case 'signIn':
      return (
        <>
          <EmptyBar />
          <KeyCard id="google" />
        </>
      )
  }
}

/** the terminal is the monobank app on a phone: it has no key, a person confirms the payment */
function TerminalCard() {
  const mono = useModuleOn()('mono')
  return (
    <Card title="Підключення">
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 p-4 text-sm">
        <dt className="text-muted-foreground">Пристрій</dt>
        <dd className="m-0 text-right">Застосунок monobank на телефоні</dd>
        <dt className="text-muted-foreground">Підтвердження оплати</dt>
        <dd className="m-0 text-right">Вручну в замовленні або касі</dd>
        <dt className="text-muted-foreground">Звіряння виплат</dt>
        <dd className="m-0 text-right">{mono ? 'За випискою monobank' : 'Вручну, виписку monobank вимкнено'}</dd>
      </dl>
    </Card>
  )
}

function ImportCard({ on }: { on: boolean }) {
  const navigate = useNavigate()
  return (
    <Card title="Перенесення">
      <div className="flex items-center justify-between gap-4 p-4">
        <span className="text-sm">Клієнти, номенклатура, замовлення</span>
        <Button disabled={!on} onClick={() => void navigate('/system/settings/import-baf')}>
          Імпорт з BAF
        </Button>
      </div>
    </Card>
  )
}
