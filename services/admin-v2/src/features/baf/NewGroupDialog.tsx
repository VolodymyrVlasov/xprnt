import { Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { FormDialog } from '@/components/shared/FormDialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { MenuField } from '@/features/constructor/view/controls'
import { useCreateNode, useTree } from '@/features/nomenclature/api'
import type { NomNode, Unit } from '@/features/nomenclature/types'
import { ApiError } from '@/lib/api'

const NEW = 'new'
const UNITS: { value: Unit; label: string }[] = [
  { value: 'sheet', label: 'Аркуш' },
  { value: 'm2', label: 'м²' },
  { value: 'mp', label: 'м.п.' },
  { value: 'pcs', label: 'Штука' },
]

/** «Паперовий · Крейдований»: two folders may have one name */
const pathOf = (nodes: NomNode[], n: NomNode): string => {
  const parent = nodes.find((x) => x.id === n.parentId)
  return parent ? `${pathOf(nodes, parent)} · ${n.name}` : n.name
}

/** a group of nomenclature made without leaving the check; prices, machines and coatings are set later in its card */
export function NewGroupDialog({ name: given, unit: guessed, onCreated, onClose }: { name: string; unit: Unit; onCreated: (id: string) => Promise<void> | void; onClose: () => void }) {
  const tree = useTree()
  const nodes = tree.data ?? []
  const folders = nodes.filter((n) => n.kind === 'folder').map((n) => ({ value: n.id, label: pathOf(nodes, n) })).sort((a, b) => a.label.localeCompare(b.label, 'uk'))
  const [name, setName] = useState(given)
  const [unit, setUnit] = useState<Unit>(guessed)
  const [chosen, setFolder] = useState<string | null>(null)
  // nothing is offered till the folders are known
  const folder = chosen ?? folders[0]?.value ?? (tree.data ? NEW : null)
  const [folderName, setFolderName] = useState('')
  // a folder made before the group failed is not made again
  const made = useRef<{ name: string; id: string } | null>(null)
  const create = useCreateNode()
  const run = async () => {
    try {
      let parentId = folder!
      if (folder === NEW) {
        const title = folderName.trim()
        if (made.current?.name !== title) made.current = { name: title, id: (await create.mutateAsync({ kind: 'folder', name: title, parentId: null })).id }
        parentId = made.current.id
      }
      const group = await create.mutateAsync({ kind: 'group', name: name.trim(), parentId, unit })
      await onCreated(group.id)
      toast.success(`Групу «${name.trim()}» створено`)
      onClose()
    } catch (e) {
      toast.error('Не вдалося створити групу', { description: e instanceof ApiError ? e.detail : undefined })
    }
  }
  return (
    <FormDialog title="Нова група" action={{ label: 'Створити', icon: <Plus />, disabled: !name.trim() || !folder || (folder === NEW && !folderName.trim()), run }} onClose={onClose}>
      <div className="flex flex-col gap-3 [--field-bg:var(--popover)]">
        <Field label="Назва">
          <Input aria-label="Назва" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <MenuField label="Папка" value={folder} groups={[{ items: folders }, { items: [{ value: NEW, label: 'Нова папка' }] }]} onChange={(v) => v && setFolder(v)} />
        {folder === NEW && (
          <Field label="Назва папки">
            <Input aria-label="Назва папки" value={folderName} onChange={(e) => setFolderName(e.target.value)} />
          </Field>
        )}
        <MenuField label="Одиниця" value={unit} groups={[{ items: UNITS }]} onChange={(v) => v && setUnit(v as Unit)} />
      </div>
    </FormDialog>
  )
}
