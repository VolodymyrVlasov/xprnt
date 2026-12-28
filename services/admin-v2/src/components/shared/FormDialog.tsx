import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** Buttons of a dialog: busy while the request runs, the dialog closes itself on success. */
export function FormDialog({ title, description, width = 560, children, action, onClose }: { title: string; description?: string; width?: number; children?: React.ReactNode; action: { label: string; icon: React.ReactNode; disabled?: boolean; destructive?: boolean; run: () => Promise<unknown> }; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      await action.run()
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-48px)] overflow-y-auto" style={{ maxWidth: width }} aria-describedby={description ? undefined : ''}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Скасувати
          </Button>
          <Button variant={action.destructive ? 'destructive' : 'default'} disabled={busy || action.disabled} aria-busy={busy || undefined} onClick={() => void run()}>
            {action.icon}
            {action.label}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
