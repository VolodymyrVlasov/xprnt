/** The end of the editor: the design is saved, the calculator gets the prints, their pictures and the list of the originals. */
import type { DesignRef, DesignScene, PlaceValue } from '@/features/constructor/types'

import { preflightFile, saveDesign } from './api'
import { layoutsOf } from './model/layouts'
import { allPrints, type Geometry, placeId, toPlaces } from './model/objects'
import { drawPrint } from './render'
import type { DesignBody, DesignObject, DesignSettings, DesignSides } from './types'

/** the picture is only looked at: files for printing are made from the originals */
const PREVIEW_PX = 480

const checked = async (o: DesignObject): Promise<DesignObject> => {
  if (o.type === 'image' && !o.preflight) return { ...o, preflight: await preflightFile(o.fileId).catch(() => null) }
  if (o.type === 'frame' && o.file && !o.file.preflight) return { ...o, file: { ...o.file, preflight: await preflightFile(o.file.id).catch(() => null) } }
  return o
}

export async function finishDesign(id: string, body: DesignBody, geometry: Geometry, scene: DesignScene, settings: DesignSettings): Promise<{ places: PlaceValue[]; design: DesignRef }> {
  // sides the product does not print on are not sold
  const keys = [...geometry.keys()].filter((k) => body.sides[k]?.length)
  const sides: DesignSides = Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await Promise.all(body.sides[k]!.map(checked))] as const)))
  await saveDesign(id, { ...body, sides })
  const prints = allPrints(sides, geometry, settings.joinMm)
  const previews: DesignRef['previews'] = {}
  for (const p of prints)
    // a bare rectangle of the manager has nothing to show
    if (p.objects.some((o) => o.type !== 'frame' || o.file)) previews[placeId(p)] = await drawPrint(p, geometry.get(p.key)!, body.edges, settings, PREVIEW_PX)
  return { places: toPlaces(prints), design: { id, previews, layouts: layoutsOf(prints), scene } }
}
