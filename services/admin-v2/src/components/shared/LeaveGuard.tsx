import { useEffect } from 'react'
import { useBlocker } from 'react-router'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'

/** Asks before unsaved changes of a card are lost: on navigation (dialog) and on closing the tab (browser). `passing` lets the page itself go on. */
export function LeaveGuard({ dirty, passing, name }: { dirty: boolean; passing: React.RefObject<boolean>; name: string }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !passing.current && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return
    const h = (x: BeforeUnloadEvent) => x.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])
  return (
    <Dialog open={blocker.state === 'blocked'} onOpenChange={(v) => !v && blocker.reset?.()}>
      <DialogContent className="w-[440px] sm:max-w-[440px]" showCloseButton={false}>
        <DialogTitle className="text-xl leading-7">Вийти без збереження?</DialogTitle>
        <DialogDescription>{name}: зміни буде втрачено.</DialogDescription>
        <DialogFooter>
          <Button variant="ghost" onClick={() => blocker.reset?.()} autoFocus>
            Залишитись
          </Button>
          <Button variant="destructive" onClick={() => blocker.proceed?.()}>
            Вийти без збереження
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
