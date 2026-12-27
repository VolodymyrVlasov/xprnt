import { useQuery } from '@tanstack/react-query'
import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { getParam } from '@/features/constructor/model/params'
import type { DesignRef, PlaceValue } from '@/features/constructor/types'
import { useGarmentTemplates } from '@/features/garments/api'
import type { GarmentTemplate } from '@/features/garments/types'

import { AdminDesigner } from './AdminDesigner'
import { getDesign, useDesignSettings } from './api'
import { draftKey, draftOf, forgetDraft, rememberDraft } from './drafts'
import { loadFonts } from './fonts'
import { finishDesign } from './finish'
import { framesOf } from './model/layouts'
import { SiteDesigner } from './SiteDesigner'
import type { DesignSettings, DesignSides } from './types'
import { type DesignerProduct, useDesigner } from './useDesigner'

export interface DesignResult {
  places: PlaceValue[]
  design: DesignRef | null
}
interface Props {
  target: DesignerProduct
  design: DesignRef | null
  places: PlaceValue[]
  /** sizes of the order: the manager checks that the print fits every one of them */
  sizes: string[]
  productMenu?: React.ReactNode
  onClose: () => void
  onDone: (r: DesignResult) => void
}

/** Product Designer: loads the settings, the fonts and the design, then opens the editor of the audience */
export default function Designer(p: Props) {
  const site = p.target.audience === 'site'
  const settings = useDesignSettings()
  const templates = useGarmentTemplates()
  const key = draftKey(p.target.product.id || 'new', p.design?.id ?? null)
  const ready = useQuery({
    queryKey: ['designs', 'open', key],
    enabled: Boolean(settings.data),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    queryFn: async ({ signal }): Promise<{ id: string; sides: DesignSides }> => {
      await loadFonts(settings.data!.fonts)
      const draft = site ? draftOf(key) : null
      for (const id of [draft, p.design?.id]) {
        const d = id && (await getDesign(id, signal).catch(() => null))
        if (d) return { id: id === draft ? d.id : crypto.randomUUID(), sides: d.sides }
      }
      return { id: crypto.randomUUID(), sides: site ? {} : framesOf(p.places, getParam(p.target.product, 'places')?.items ?? [], p.design) }
    },
  })
  const failed = [settings, templates, ready].find((q) => q.isError)
  if (failed)
    return (
      <div className="grid h-full place-content-center gap-3 bg-background text-center">
        <p className="m-0 text-destructive">Не вдалося відкрити редактор</p>
        <div className="flex justify-center gap-2">
          <Button onClick={() => void failed.refetch()}>Спробувати ще раз</Button>
          <Button variant="outline" onClick={p.onClose}>
            Закрити
          </Button>
        </div>
      </div>
    )
  if (!settings.data || !templates.data || !ready.data)
    return (
      <div role="status" aria-label="Відкриваємо редактор" className="grid h-full place-items-center bg-background text-muted-foreground">
        <LoaderCircle className="size-6 animate-spin" />
      </div>
    )
  return <Loaded {...p} settings={settings.data} templates={templates.data} id={ready.data.id} initial={ready.data.sides} storageKey={key} />
}

function Loaded({ target, sizes, productMenu, onClose, onDone, settings, templates, id, initial, storageKey }: Props & { settings: DesignSettings; templates: GarmentTemplate[]; id: string; initial: DesignSides; storageKey: string }) {
  const site = target.audience === 'site'
  const [size, setSize] = useState(target.size)
  const [busy, setBusy] = useState(false)
  const d = useDesigner({ id, initial, settings, templates, target, size: site ? target.size : size, autosave: site })

  const done = async () => {
    setBusy(true)
    try {
      // sides the product does not print on are not sold
      const sides = Object.fromEntries(d.keys.filter((k) => d.sides[k]?.length).map((k) => [k, d.sides[k]!])) as DesignSides
      if (!d.places.length) return onDone({ places: [], design: null })
      const { design } = await finishDesign(id, sides, settings)
      if (site) forgetDraft(storageKey)
      onDone({ places: d.places, design: { ...design, fill: target.fill, shirt: target.item } })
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
