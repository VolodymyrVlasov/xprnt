import { useQuery } from '@tanstack/react-query'
import { LoaderCircle } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import type { PlaceKey } from '@/features/constructor/types'

import { AdminDesigner } from './AdminDesigner'
import { getDesign, saveDesign, useDesignSettings } from './api'
import { draftKey, draftOf, forgetDraft, rememberDraft } from './drafts'
import { loadFonts } from './fonts'
import type { PrintPlace } from './model/objects'
import { drawSide } from './render'
import { SiteDesigner } from './SiteDesigner'
import type { DesignSettings, DesignSides } from './types'
import { type DesignerProduct, useDesigner } from './useDesigner'

export interface DesignResult {
  places: PrintPlace[]
  design: { id: string; previews: Partial<Record<PlaceKey, string>> } | null
}
interface Props {
  target: Omit<DesignerProduct, 'fill'>
  designId: string | null
  places: PrintPlace[]
  /** sizes of the order: the manager checks that the print fits every one of them */
  sizes: string[]
  productMenu?: React.ReactNode
  onClose: () => void
  onDone: (r: DesignResult) => void
}

/** the print set by numbers, without a design */
const framesOf = (places: PrintPlace[]): DesignSides =>
  Object.fromEntries(places.map((p) => [p.key, [{ id: crypto.randomUUID(), type: 'frame', file: null, x: p.dx, y: p.top + p.height / 2, w: p.width, h: p.height, rot: 0 }]]))

/** Product Designer: loads the settings, the fonts and the design, then opens the editor of the audience */
export default function Designer(p: Props) {
  const site = p.target.audience === 'site'
  const settings = useDesignSettings()
  const key = draftKey(p.target.product.id || 'new', p.designId)
  const ready = useQuery({
    queryKey: ['designs', 'open', key],
    enabled: Boolean(settings.data),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    queryFn: async ({ signal }): Promise<{ id: string; sides: DesignSides }> => {
      await loadFonts(settings.data!.fonts)
      const draft = site ? draftOf(key) : null
      for (const id of [draft, p.designId]) {
        const d = id && (await getDesign(id, signal).catch(() => null))
        if (d) return { id: id === draft ? d.id : crypto.randomUUID(), sides: d.sides }
      }
      return { id: crypto.randomUUID(), sides: site ? {} : framesOf(p.places) }
    },
  })
  if (settings.isError || ready.isError)
    return (
      <div className="grid h-full place-content-center gap-3 bg-background text-center">
        <p className="m-0 text-destructive">Не вдалося відкрити редактор</p>
        <div className="flex justify-center gap-2">
          <Button onClick={() => void (settings.isError ? settings.refetch() : ready.refetch())}>Спробувати ще раз</Button>
          <Button variant="outline" onClick={p.onClose}>
            Закрити
          </Button>
        </div>
      </div>
    )
  if (!settings.data || !ready.data)
    return (
      <div role="status" aria-label="Відкриваємо редактор" className="grid h-full place-items-center bg-background text-muted-foreground">
        <LoaderCircle className="size-6 animate-spin" />
      </div>
    )
  return <Loaded {...p} settings={settings.data} id={ready.data.id} initial={ready.data.sides} storageKey={key} />
}

function Loaded({ target: t, sizes, productMenu, onClose, onDone, settings, id, initial, storageKey }: Props & { settings: DesignSettings; id: string; initial: DesignSides; storageKey: string }) {
  const site = t.audience === 'site'
  const [size, setSize] = useState(t.size)
  const [busy, setBusy] = useState(false)
  const target: DesignerProduct = useMemo(() => ({ ...t, fill: settings.shirt.colors[t.color ?? ''] ?? '#ffffff' }), [t, settings])
  const d = useDesigner({ id, initial, settings, target, size: site ? t.size : size, autosave: site })

  const done = async () => {
    setBusy(true)
    try {
      // sides the product does not print on are not sold
      const sides = Object.fromEntries(d.keys.filter((k) => d.sides[k]?.length).map((k) => [k, d.sides[k]!])) as DesignSides
      if (!d.places.length) return onDone({ places: [], design: null })
      await saveDesign(id, sides)
      const previews: Partial<Record<PlaceKey, string>> = {}
      for (const k of d.keys) {
        // a bare rectangle of the manager has nothing to show
        const drawn = sides[k]?.filter((o) => o.type !== 'frame' || o.file)
        const url = drawn?.length ? await drawSide(sides[k]!, settings) : null
        if (url) previews[k] = url
      }
      if (site) forgetDraft(storageKey)
      onDone({ places: d.places, design: { id, previews } })
    } catch (e) {
      toast.error((e as Error).message || 'Не вдалося зберегти дизайн')
    } finally {
      setBusy(false)
    }
  }
  if (!site) return <AdminDesigner d={d} settings={settings} target={target} sizes={sizes} size={size} onSize={setSize} busy={busy} onClose={onClose} onDone={() => void done()} />
  return (
    <SiteDesigner
      d={d}
      settings={settings}
      target={target}
      productMenu={productMenu}
      onClose={() => {
        if (d.sides !== initial) rememberDraft(storageKey, id)
        onClose()
      }}
      onDone={() => void done()}
    />
  )
}
