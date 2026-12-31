import { GraduationCap } from 'lucide-react'
import { useLocation } from 'react-router'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useCurrentUser } from '@/features/auth/authStore'
import { canAccessPath, CAPABILITIES, rolesOf, sortRoles } from '@/lib/permissions'
import { useUiStore } from '@/lib/uiStore'
import type { Role } from '@/types'

import { ROUTES, SECTIONS, sectionFor, type Step } from './steps'
import { useTour } from './store'

/** «Навчання» in the top bar (on a phone — in the menu, next to the theme); hidden by the switch of «Профіль» */
export function TrainingButton({ size = 'icon', className, onStart }: { size?: 'icon' | 'icon-lg'; className?: string; onStart?: () => void }) {
  const user = useCurrentUser()
  const role = user.role.role
  const hidden = useUiStore((s) => s.trainingHidden[user.id])
  const start = useTour((s) => s.start)
  const { pathname } = useLocation()
  if (hidden) return null
  const here = sectionFor(pathname)
  // a route for every right of the person; the administrator may walk through anybody's, to teach
  const routes: Role[] = role === 'admin' ? ['admin', 'manager', 'prepress', 'postpress'] : sortRoles(rolesOf(user))
  const run = (steps: Step[]) => {
    onStart?.()
    start(steps.filter((s) => (!s.path || canAccessPath(role, s.path)) && (!s.needs || CAPABILITIES[role][s.needs])))
  }
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size={size} className={className} aria-label="Навчання" title="Навчання">
          <GraduationCap />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {here && (
          <>
            {/* the section that is open is not left: its steps have no address */}
            <DropdownMenuItem className="phone:min-h-11" onSelect={() => run(SECTIONS[here].map((s) => ({ ...s, path: undefined })))}>
              Про цей розділ
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Весь шлях роботи</DropdownMenuLabel>
        {routes.map((r) => (
          <DropdownMenuItem key={r} className="phone:min-h-11" onSelect={() => run(ROUTES[r].sections.flatMap((k) => SECTIONS[k]))}>
            {ROUTES[r].title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
