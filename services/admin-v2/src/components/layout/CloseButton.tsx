import { X } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { closeTarget } from '@/lib/closeTarget'
import { useUiStore } from '@/lib/uiStore'

/** «Закрити» of the page, in the header left of the title. A page opened from a document goes back to it. */
export function CloseButton() {
  const navigate = useNavigate()
  const { pathname, state } = useLocation()
  const own = useUiStore((s) => s.closeHandler)
  const target = closeTarget(pathname)
  if (!target) return null
  const returnTo = (state as { returnTo?: string } | null)?.returnTo
  return (
    <Button variant="ghost" size="icon-sm" className="-ml-2 phone:ml-0" aria-label="Закрити" title="Закрити" onClick={own ?? (() => void navigate(returnTo ?? target))}>
      <X />
    </Button>
  )
}
