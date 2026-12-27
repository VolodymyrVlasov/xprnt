/** The end of the editor: the design is saved, the calculator gets pictures and the list of the originals. */
import type { DesignRef, PlaceKey } from '@/features/constructor/types'

import { preflightFile, saveDesign } from './api'
import { layoutsOf } from './model/layouts'
import { PLACE_ORDER } from './model/objects'
import { drawSide } from './render'
import type { DesignObject, DesignSettings, DesignSides } from './types'

/** the picture is only looked at: files for printing are made from the originals */
const PREVIEW_PX = 480

const checked = async (o: DesignObject): Promise<DesignObject> => {
  if (o.type === 'image' && !o.preflight) return { ...o, preflight: await preflightFile(o.fileId).catch(() => null) }
  if (o.type === 'frame' && o.file && !o.file.preflight) return { ...o, file: { ...o.file, preflight: await preflightFile(o.file.id).catch(() => null) } }
  return o
}

export async function finishDesign(id: string, sides: DesignSides, settings: DesignSettings): Promise<{ sides: DesignSides; design: DesignRef }> {
  const keys = PLACE_ORDER.filter((k) => sides[k]?.length)
  const full: DesignSides = Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await Promise.all(sides[k]!.map(checked))] as const)))
  await saveDesign(id, full)
  const previews: Partial<Record<PlaceKey, string>> = {}
  for (const k of keys) {
    // a bare rectangle of the manager has nothing to show
    const url = full[k]!.some((o) => o.type !== 'frame' || o.file) ? await drawSide(full[k]!, settings, PREVIEW_PX) : null
    if (url) previews[k] = url
  }
  return { sides: full, design: { id, previews, layouts: layoutsOf(full) } }
}
