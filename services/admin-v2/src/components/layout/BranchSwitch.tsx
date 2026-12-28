import { ChevronDown, MapPin } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ALL_BRANCHES, chooseBranch, useBranchScope } from '@/features/branches/scope'

/** «Філія» in the header (Br-Orders): only for a person with two branches or more. */
export function BranchSwitch() {
  const { branches, multi, canAll, branchId, nameOf } = useBranchScope()
  if (!multi) return null
  const name = branchId ? nameOf(branchId) : 'Усі філії'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" aria-label={`Філія: ${name}`} className="phone:border-0 phone:px-2.5 phone:shadow-none">
          <MapPin className="text-muted-foreground" />
          <span className="phone:hidden">{name}</span>
          <ChevronDown className="text-muted-foreground phone:hidden" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuRadioGroup value={branchId ?? ALL_BRANCHES} onValueChange={chooseBranch}>
          {canAll && (
            <>
              <DropdownMenuRadioItem value={ALL_BRANCHES}>Усі філії</DropdownMenuRadioItem>
              <DropdownMenuSeparator />
            </>
          )}
          {branches.map((b) => (
            <DropdownMenuRadioItem key={b.id} value={b.id}>
              <span className="flex flex-col">
                {b.name}
                <span className="text-xs text-muted-foreground">{b.address || 'адресу не вказано'}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
