import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { NomCard } from '@/features/nomenclature/parts'
import { KIND_COLOR, KIND_LABEL, KINDS } from '@/features/production/view'

import type { Skill } from './api'

type Level = Skill['level']
const LEVELS: Array<{ value: Level; label: string }> = [
  { value: 'main', label: 'Виконує' },
  { value: 'backup', label: 'Підміна' },
  { value: 'none', label: 'Ні' },
]

/** «Уміння» (Person-Work): what the person does as the main work, what as a replacement. `changed` — not saved yet. */
export function SkillsCard({ skills, changed, onChange }: { skills: Skill[] | undefined; changed: Record<string, Level>; onChange: (v: Record<string, Level>) => void }) {
  const level = (s: Skill) => changed[s.key] ?? s.level
  const free = skills?.filter((s) => level(s) === 'none') ?? []
  return (
    <NomCard
      title="Уміння"
      actions={
        <Button variant="ghost" size="sm" disabled={!free.length} onClick={() => onChange({ ...changed, ...Object.fromEntries(free.map((s) => [s.key, 'backup' as const])) })}>
          Вміє все
        </Button>
      }
    >
      {!skills && <Skeleton className="h-64" />}
      {skills?.length === 0 && <span className="text-[13px] text-muted-foreground">Немає операцій</span>}
      {skills &&
        KINDS.map((k) => {
          const own = skills.filter((s) => s.kind === k)
          if (!own.length) return null
          return (
            <section key={k} aria-label={KIND_LABEL[k]} className="flex flex-col gap-2">
              <h3 className="m-0 flex h-7 items-center gap-2 text-xs font-semibold">
                <i className="size-2.5 rounded-[2px]" style={{ background: KIND_COLOR[k] }} />
                {KIND_LABEL[k]}
              </h3>
              {own.map((s) => (
                <div key={s.key} className="flex min-h-8 items-center gap-3 phone:gap-2">
                  <span className="min-w-0 flex-1 text-[13px] leading-[18px]">
                    {s.name} {s.machineName && s.machineName !== s.name && <span className="text-muted-foreground">{s.machineName}</span>}
                  </span>
                  <Segmented<Level> ariaLabel={[s.name, s.machineName].filter(Boolean).join(', ')} value={level(s)} onChange={(v) => onChange({ ...changed, [s.key]: v })} options={LEVELS} className="phone:[&>button]:px-2" />
                </div>
              ))}
            </section>
          )
        })}
    </NomCard>
  )
}
