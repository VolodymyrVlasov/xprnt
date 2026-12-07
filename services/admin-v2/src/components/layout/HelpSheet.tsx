import { BookOpen } from 'lucide-react'
import { useEffect } from 'react'

import { StateBlock } from '@/components/shared/StateBlock'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useUiStore } from '@/lib/uiStore'

/** Help: header button «?» or F1 → 480 px Sheet. Real content (GET /help/{route}) is a later stage. */
export function HelpSheet({ pageTitle }: { pageTitle: string }) {
  const open = useUiStore((s) => s.helpOpen)
  const setOpen = useUiStore((s) => s.setHelpOpen)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault()
        setOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setOpen])

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="right" className="w-[480px] gap-0 p-0 sm:max-w-[480px]">
        <SheetHeader className="h-14 flex-row items-center border-b px-5 py-0">
          <div className="flex flex-col">
            <SheetDescription className="text-xs leading-[14px]">Довідка</SheetDescription>
            <SheetTitle className="text-[15px] leading-5">{pageTitle}</SheetTitle>
          </div>
        </SheetHeader>
        <StateBlock className="flex-1" icon={<BookOpen />} title="Довідка — наступний етап" text="Тут буде інструкція до поточної сторінки, пошук по довідці й «Написати в підтримку»." />
      </SheetContent>
    </Sheet>
  )
}
