import { useNavigate } from 'react-router'

import { cn } from '@/lib/utils'

const TABS = [
  { key: 'products', label: 'Вироби', path: '/catalog/constructor' },
  { key: 'garments', label: 'Лекала', path: '/catalog/constructor/garments' },
] as const

/** «Вироби · Лекала» in the action row of both journals (Cnst-List, Tpl-List) */
export function ConstructorTabs({ active }: { active: (typeof TABS)[number]['key'] }) {
  const navigate = useNavigate()
  return (
    <div role="tablist" aria-label="Що показати" className="ml-1 inline-flex h-9 items-center gap-0.5 rounded-lg bg-muted p-[3px]">
      {TABS.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={t.key === active}
          onClick={() => t.key !== active && navigate(t.path)}
          className={cn('inline-flex h-[30px] cursor-pointer items-center rounded-md border-none px-3 text-[13px] font-medium', t.key === active ? 'bg-background text-foreground shadow-xs' : 'bg-transparent text-muted-foreground hover:text-foreground')}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}
