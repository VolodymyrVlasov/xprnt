import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { BranchField } from '@/features/branches/BranchField'
import { useBranchScope } from '@/features/branches/scope'

/** «Дублювати» with several branches: the same model may stand in another one. */
export function DuplicateDialog({ machine, onClose, onPick }: { machine: { name: string; branchId: string } | null; onClose: () => void; onPick: (branchId: string) => void }) {
  const { branches } = useBranchScope()
  const [chosen, setChosen] = useState<string | null>(null)
  const value = chosen ?? machine?.branchId ?? ''
  const close = () => {
    setChosen(null)
    onClose()
  }
  return (
    <Dialog open={machine !== null} onOpenChange={(v) => !v && close()}>
      <DialogContent className="gap-5 sm:max-w-[440px]" style={{ '--field-bg': 'var(--background)' } as React.CSSProperties}>
        <DialogTitle>Дублювати «{machine?.name}»</DialogTitle>
        <DialogDescription className="sr-only">Філія, у якій стоїть копія</DialogDescription>
        <BranchField value={value} branches={branches} onChange={setChosen} />
        <DialogFooter className="sm:flex-row sm:justify-start">
          <Button
            onClick={() => {
              onPick(value)
              close()
            }}
          >
            Дублювати
          </Button>
          <Button variant="outline" onClick={close}>
            Скасувати
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
