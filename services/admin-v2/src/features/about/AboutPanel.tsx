import { useEffect } from 'react'

import { Logo } from '@/components/shared/Logo'
import { useCurrentUser } from '@/features/auth/authStore'
import { Card, Chip } from '@/features/money/parts'
import { formatDate } from '@/lib/format'
import { useUiStore } from '@/lib/uiStore'

import { byType, CHANGE_LABEL, type ChangeType, type Release, RELEASES, VERSION } from './releases'

const CHIP: Record<ChangeType, string> = {
  new: 'bg-success-soft text-success',
  better: 'bg-primary/10 text-primary',
  fixed: 'bg-muted text-muted-foreground',
}

/** «Про програму», the first item of the section /help (About): the version and what has changed */
export function AboutPanel() {
  const { id } = useCurrentUser()
  const setSeenVersion = useUiStore((s) => s.setSeenVersion)
  useEffect(() => setSeenVersion(id, VERSION), [id, setSeenVersion])
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Версія програми" className="flex items-center justify-between gap-4 rounded-lg border bg-card p-4">
        <Logo />
        <span className="num text-right">
          <span className="block text-sm font-semibold">Версія {VERSION}</span>
          <span className="block text-xs leading-4 text-muted-foreground">{formatDate(RELEASES[0].date)}</span>
        </span>
      </section>
      {RELEASES.map((r) => (
        <ReleaseCard key={r.version} release={r} />
      ))}
    </div>
  )
}

const ReleaseCard = ({ release: r }: { release: Release }) => (
  <Card title={`Версія ${r.version}`} actions={<span className="num text-xs text-muted-foreground">{formatDate(r.date)}</span>}>
    {r.note && <p className="m-0 border-b px-4 py-3 text-sm">{r.note}</p>}
    <div className="divide-y">
      {byType(r).map((g) => (
        <div key={g.type} className="flex gap-4 px-4 py-3 phone:flex-col phone:gap-2">
          <div className="w-28 flex-none">
            <Chip className={CHIP[g.type]}>{CHANGE_LABEL[g.type]}</Chip>
          </div>
          <ul className="m-0 flex min-w-0 list-none flex-col gap-2.5 p-0 text-sm leading-5">
            {g.items.map((c) => (
              <li key={c.text}>
                {c.title && <span className="font-medium">{c.title}. </span>}
                {c.text}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  </Card>
)
