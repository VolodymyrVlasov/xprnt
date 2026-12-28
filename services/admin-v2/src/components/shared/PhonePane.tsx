import { FolderTree, X } from 'lucide-react'
import { useState } from 'react'

import { HeaderSlot } from '@/components/shared/HeaderExtra'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { usePhone } from '@/lib/usePhone'

/**
 * A pane that stands beside the list on a wide screen (folders, groups). On a phone it opens from the header;
 * `pick` changes when something was chosen there, and the pane closes.
 */
export function PhonePane({ label, pick, children }: { label: string; pick: string | number | null; children: React.ReactNode }) {
  const phone = usePhone()
  const [open, setOpen] = useState(false)
  const [was, setWas] = useState(pick)
  if (was !== pick) {
    setWas(pick)
    setOpen(false)
  }
  if (!phone) return children
  return (
    <>
      <HeaderSlot id="header-rail">
        <Button variant="ghost" size="icon" aria-label={label} onClick={() => setOpen(true)}>
          <FolderTree />
        </Button>
      </HeaderSlot>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" showCloseButton={false} className="gap-0 p-0">
          <div className="flex h-14 flex-none items-center justify-between border-b pr-2 pl-4">
            <SheetTitle className="text-[17px]">{label}</SheetTitle>
            <SheetDescription className="sr-only">{label}</SheetDescription>
            <Button variant="ghost" size="icon" aria-label="Закрити" onClick={() => setOpen(false)}>
              <X />
            </Button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col p-3 *:w-full! *:flex-1">{children}</div>
        </SheetContent>
      </Sheet>
    </>
  )
}
