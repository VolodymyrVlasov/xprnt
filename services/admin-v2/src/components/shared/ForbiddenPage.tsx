import { ChevronLeft, Lock } from 'lucide-react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'

import { Button } from '@/components/ui/button'
import { useRole } from '@/features/auth/authStore'
import { CAPABILITIES, navItemForPath } from '@/lib/permissions'

import { RightRail } from './RightRail'
import { StateBlock } from './StateBlock'

/** ForbiddenState (screens/13-system/Forbidden-Prepress.html) */
export function ForbiddenPage({ path }: { path?: string }) {
  const location = useLocation()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const role = useRole()
  const attempted = path ?? params.get('from') ?? location.pathname
  const section = navItemForPath(attempted)?.label ?? 'розділу'
  const worker = CAPABILITIES[role].isWorker

  return (
    <>
      <section className="mt-2 rounded-lg border bg-card">
        <StateBlock
          className="min-h-[520px] p-12"
          icon={<Lock />}
          code="403"
          title={`Немає доступу до розділу «${section}»`}
          titleAs="h1"
          titleClassName="text-xl leading-7 tracking-[-0.01em]"
          text="Цей розділ доступний лише адміністратору. Якщо доступ потрібен для роботи, зверніться до адміністратора друкарні."
        >
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => navigate('/dashboard')}>
              <ChevronLeft />
              {worker ? 'До черги цеху' : 'До дашборду'}
            </Button>
          </div>
          <span className="text-xs text-muted-foreground">
            Спроба відкрити: <span className="mono font-normal">{attempted}</span>
          </span>
        </StateBlock>
      </section>
      <RightRail />
    </>
  )
}
