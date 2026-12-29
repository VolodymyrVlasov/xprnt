import { ArrowLeft, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'

import { NewDot } from '@/components/layout/NewDot'
import { Button } from '@/components/ui/button'
import { AboutPanel } from '@/features/about/AboutPanel'
import { VERSION } from '@/features/about/releases'
import { useNewVersion } from '@/features/about/useNewVersion'
import { Card } from '@/features/money/parts'
import { usePhone } from '@/lib/usePhone'
import { usePageTitle } from '@/lib/usePageTitle'
import { cn } from '@/lib/utils'

import { HELP } from './content'
import { searchHelp } from './search'
import { Rich, Topic } from './TopicBody'
import { HELP_GROUPS, helpPath } from './topic'

const row = 'flex min-h-9 items-center gap-2 px-4 py-1.5 text-sm text-foreground no-underline hover:bg-accent hover:no-underline phone:min-h-11'

/**
 * «Довідка і про програму» (/help/:topic, About, Help-All): the version with its changes and the help of
 * every section in one place. On a phone the list and the opened topic are two screens: /help is the list.
 */
export function HelpPage() {
  usePageTitle('Довідка і про програму')
  const { topic } = useParams()
  const phone = usePhone()
  const newVersion = useNewVersion()
  const [q, setQ] = useState('')
  const hits = useMemo(() => searchHelp(q), [q])
  const key = topic && topic !== 'about' && HELP[topic] ? topic : null
  // a phone opens «Про програму» by its own address, because /help there is the list
  const about = phone ? '/help/about' : '/help'
  const item = (to: string, on: boolean, children: React.ReactNode) => (
    <Link key={to} to={to} aria-current={on ? 'page' : undefined} className={cn(row, on && 'bg-accent font-medium shadow-[inset_3px_0_0_var(--primary)]')}>
      {children}
    </Link>
  )
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[320px_minmax(0,880px)] gap-4 phone:flex phone:flex-none phone:flex-col">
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
                </div>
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
          {key ? (
            <Card title={HELP[key].title}>
              <div className="p-4 text-sm">
                <Topic t={HELP[key]} />
              </div>
            </Card>
          ) : (
            <AboutPanel />
          )}
        </div>
      )}
    </div>
  )
}
