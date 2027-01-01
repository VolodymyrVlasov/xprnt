import { ArrowLeft, Plus, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'

import { NewDot } from '@/components/layout/NewDot'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AboutPanel } from '@/features/about/AboutPanel'
import { VERSION } from '@/features/about/releases'
import { useNewVersion } from '@/features/about/useNewVersion'
import { useRole } from '@/features/auth/authStore'
import { Card } from '@/features/money/parts'
import { usePhone } from '@/lib/usePhone'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { useOpenQuestions, useProcesses } from './api'
import { useAskOn } from './ask'
import { ChatPanel } from './ChatPanel'
import { HELP } from './topics'
import { ProcessCard, ProcessForm } from './ProcessCard'
import { QuestionsCard } from './QuestionsCard'
import { searchHelp } from './search'
import { Rich, Topic } from './TopicBody'
import { HELP_GROUPS, helpPath, processKey } from './topic'

const row = 'flex min-h-9 items-center gap-2 px-4 py-1.5 text-sm text-foreground no-underline hover:bg-accent hover:no-underline phone:min-h-11'

/**
 * «Довідка» (/help/:topic, About, Help-All): the version with its changes and the help of
 * every section in one place and the processes of the shop, with the chat with the AI on the right.
 * On a phone the list, the opened topic and the chat are separate screens: /help is the list.
 */
export function HelpPage() {
  usePageTitle('Довідка')
  const { topic } = useParams()
  const phone = usePhone()
  const newVersion = useNewVersion()
  const [q, setQ] = useState('')
  const processes = useProcesses()
  const list = processes.data
  const hits = useMemo(() => searchHelp(q, list), [q, list])
  const admin = useRole() === 'admin'
  const askOn = useAskOn()
  const questions = useOpenQuestions(admin && askOn)
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [editing, setEditing] = useState<string | null>(null)
  const process = list?.find((p) => processKey(p.id) === topic)
  const special = topic === 'ask' || topic === 'new' || topic === 'questions'
  const known = topic && (special || topic.startsWith('p-') || (topic !== 'about' && HELP[topic]))
  // the chat stands beside the page on a desktop, so its address there shows the start of the section
  const key = known && (phone || topic !== 'ask') ? topic : null
  // a phone opens «Про програму» by its own address, because /help there is the list
  const about = phone ? '/help/about' : '/help'
  const item = (to: string, on: boolean, children: React.ReactNode) => (
    <Link key={to} to={to} aria-current={on ? 'page' : undefined} className={cn(row, on && 'bg-accent font-medium shadow-[inset_3px_0_0_var(--primary)]')}>
      {children}
    </Link>
  )
  const home = <Navigate to={about} replace />
  const right = () => {
    if (!key) return <AboutPanel />
    if (key === 'ask') return askOn ? <ChatPanel page="About" className="flex-1 phone:min-h-[calc(100dvh-210px)] phone:flex-none" /> : home
    if (key === 'questions') return admin && askOn ? <QuestionsCard /> : home
    if (key === 'new') {
      const from = params.get('question')
      if (!admin) return home
      if (from && questions.isPending && askOn) return <Skeleton className="h-64" />
      return <ProcessForm key={from} question={questions.data?.find((x) => x.id === from)} onDone={(p) => void navigate(helpPath(processKey(p.id)))} onCancel={() => void navigate(from ? '/help/questions' : about)} />
    }
    if (key.startsWith('p-')) {
      if (processes.isPending) return <Skeleton className="h-64" />
      if (processes.isError) return <p className="m-0 text-sm text-destructive">Не вдалося завантажити процес</p>
      if (!process) return home
      if (admin && editing === key) return <ProcessForm p={process} onDone={() => setEditing(null)} onCancel={() => setEditing(null)} />
      return <ProcessCard p={process} admin={admin} onEdit={() => setEditing(key)} onRemoved={() => void navigate(about)} />
    }
    return (
      <Card title={HELP[key].title}>
        <div className="p-4 text-sm">
          <Topic t={HELP[key]} />
        </div>
      </Card>
    )
  }
  const askPage = key && !special ? key : 'About'
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 phone:flex-none">
      <div
        className={cn(
          'grid min-h-0 flex-1 gap-4 phone:flex phone:flex-none phone:flex-col',
          askOn ? 'grid-cols-[minmax(220px,280px)_minmax(0,1fr)_minmax(300px,380px)]' : 'grid-cols-[320px_minmax(0,880px)]',
        )}
      >
        {(!phone || !topic) && (
          <nav aria-label="Розділи довідки" className="flex min-h-0 flex-col rounded-lg border bg-card">
            <div className="flex-none border-b p-3">
              <label className="flex h-10 items-center gap-2 rounded-md border border-input-soft px-3">
                <Search className="size-4 flex-none text-muted-foreground" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Пошук у довідці" aria-label="Пошук у довідці" className="min-w-0 flex-1 border-none bg-transparent text-sm outline-none" />
                {q && (
                  <button type="button" aria-label="Очистити пошук" onClick={() => setQ('')} className="grid cursor-pointer place-items-center border-none bg-transparent p-0 text-muted-foreground">
                    <X className="size-4" />
                  </button>
                )}
              </label>
            </div>
            <div className="min-h-0 flex-1 overflow-auto pb-2">
              {hits ? (
                <>
                  {hits.length === 0 && <p className="m-0 p-4 text-[13px] text-muted-foreground">Нічого не знайдено</p>}
                  {hits.slice(0, 30).map((h, i) => (
                    <Link key={i} to={h.k === 'About' ? about : helpPath(h.k)} className={cn(row, 'flex-col items-start gap-0.5')}>
                      <span className="text-xs text-muted-foreground">
                        {h.title} · {h.h}
                      </span>
                      <span className="text-[13px]">
                        <Rich text={h.x} />
                      </span>
                    </Link>
                  ))}
                </>
              ) : (
                <>
                  <div className="border-b py-2">
                    {item(
                      about,
                      !phone && !key,
                      <>
                        Про програму
                        {newVersion && <NewDot className="ml-auto" />}
                        <span className={cn('num text-xs font-normal text-muted-foreground', !newVersion && 'ml-auto')}>{VERSION}</span>
                      </>,
                    )}
                    {phone && askOn && item('/help/ask', false, 'Чат з ШІ')}
                    {admin &&
                      askOn &&
                      item(
                        '/help/questions',
                        key === 'questions',
                        <>
                          Без відповіді
                          {Boolean(questions.data?.length) && <span className="num ml-auto text-xs font-normal text-muted-foreground">{questions.data!.length}</span>}
                        </>,
                      )}
                  </div>
                  {(admin || Boolean(list?.length)) && (
                    <div>
                      <div className="flex min-h-9 items-center justify-between pt-1 pr-2 pl-4 text-xs font-medium text-muted-foreground">
                        Процеси
                        {admin && (
                          <Button variant="ghost" size="icon-sm" aria-label="Новий процес" title="Новий процес" asChild>
                            <Link to="/help/new">
                              <Plus />
                            </Link>
                          </Button>
                        )}
                      </div>
                      {list?.map((p) =>
                        item(
                          helpPath(processKey(p.id)),
                          key === processKey(p.id),
                          <>
                            <span className="min-w-0 flex-1">{p.title}</span>
                            {!p.published && <span className="flex-none text-xs font-normal text-warning">Чернетка</span>}
                          </>,
                        ),
                      )}
                      {processes.isError && <p className="m-0 px-4 py-2 text-[13px] text-destructive">Не вдалося завантажити процеси</p>}
                    </div>
                  )}
                  {HELP_GROUPS.map((g) => (
                    <div key={g.label}>
                      <div className="px-4 pt-3 pb-1 text-xs font-medium text-muted-foreground">{g.label}</div>
                      {g.keys.map((k) => item(helpPath(k), k === key, HELP[k].title))}
                    </div>
                  ))}
                </>
              )}
            </div>
          </nav>
        )}
        {(!phone || topic) && (
          <div key={key} className="flex min-h-0 flex-col gap-3 overflow-auto phone:overflow-visible">
            {phone && (
              <Button variant="outline" className="self-start" asChild>
                <Link to="/help" className="text-foreground no-underline">
                  <ArrowLeft />
                  Уся довідка
                </Link>
              </Button>
            )}
            {right()}
          </div>
        )}
        {!phone && askOn && <ChatPanel page={askPage} />}
      </div>
    </div>
  )
}
