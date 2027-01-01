import { Check, LoaderCircle, Save } from 'lucide-react'

import { Button } from '@/components/ui/button'

/**
 * The action row of a document: «Зберегти і закрити» · «Зберегти» · «Скасувати», the same on every screen.
 * «Закрити» goes to the journal of the document; unsaved changes are asked about by the guard of the page.
 */
export function DocActions({
  dirty,
  canSave,
  busy,
  create,
  onSave,
  onClose,
}: {
  dirty: boolean
  canSave: boolean
  busy?: boolean
  /** a new document: there is nothing to close as «saved» yet */
  create?: boolean
  onSave: (close: boolean) => void
  onClose: () => void
}) {
  const touched = dirty || Boolean(create)
  return (
    <div role="group" aria-label="Дії з документом" className="flex flex-none items-center gap-2 phone:w-full phone:gap-1 phone:[&>button]:flex-1 phone:[&>button]:px-2 phone:[&_svg]:hidden">
      <Button size="main" disabled={busy || (touched && !canSave)} aria-busy={busy || undefined} onClick={() => (touched ? onSave(true) : onClose())}>
        {busy ? <LoaderCircle className="animate-spin" /> : <Check />}
        Зберегти і закрити
      </Button>
      <Button variant="outline" disabled={busy || !touched || !canSave} onClick={() => onSave(false)}>
        <Save />
        Зберегти
      </Button>
      <Button variant="ghost" disabled={busy} onClick={onClose}>
        Скасувати
      </Button>
    </div>
  )
}
