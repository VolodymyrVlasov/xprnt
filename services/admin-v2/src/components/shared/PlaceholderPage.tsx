import { Construction } from 'lucide-react'
import { useLocation } from 'react-router'

import { navItemForPath } from '@/lib/permissions'

import { RightRail } from './RightRail'
import { StateBlock } from './StateBlock'

/** Every sidebar section that is not part of the prototype yet. */
export function PlaceholderPage({ title, text }: { title?: string; text?: string }) {
  const { pathname } = useLocation()
  const label = title ?? navItemForPath(pathname)?.label ?? 'Розділ'
  return (
    <>
      <section className="mt-2 rounded-lg border bg-card">
        <StateBlock
          className="min-h-[520px] p-12"
          icon={<Construction />}
          title="Розділ у розробці"
          titleAs="h1"
          titleClassName="text-xl leading-7 tracking-[-0.01em]"
          text={text ?? `«${label}» зʼявиться в наступних етапах. Дизайн розділу вже є — зараз це заглушка прототипу.`}
        >
          <span className="text-xs text-muted-foreground">
            Маршрут: <span className="mono font-normal">{pathname}</span>
          </span>
        </StateBlock>
      </section>
      <RightRail />
    </>
  )
}
