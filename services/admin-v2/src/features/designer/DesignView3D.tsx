import { useEffect, useState } from 'react'

import { Shirt3D, type ShirtTurn } from '@/features/garments/Shirt3D'
import type { ShirtArtwork } from '@/features/garments/viewer'

import { drawSheet } from './render'
import type { DesignSettings } from './types'
import type { DesignerState } from './useDesigner'

const START_YAW = -0.5

/** Pd-Shirt-3D: the current design on the shirt of the same measurements. Only to look at: size and position are set on the flat drawing */
export function DesignView3D({ d, settings, fill, zoom, turnTo, onGrab }: { d: DesignerState; settings: DesignSettings; fill: string; zoom: number; turnTo: ShirtTurn | null; onGrab: () => void }) {
  const { sides, geometry, keys } = d
  const [art, setArt] = useState<ShirtArtwork>()
  useEffect(() => {
    let on = true
    // one broken picture must not take the others away
    const sheets = keys.filter((k) => sides[k]?.length).map(async (k) => [k, await drawSheet(sides[k]!, geometry.get(k)!, settings).catch(() => null)] as const)
    void Promise.all(sheets).then((all) => on && setArt(Object.fromEntries(all.filter(([, c]) => c))))
    return () => {
      on = false
    }
  }, [sides, geometry, keys, settings])
  return <Shirt3D className="min-h-0 flex-1" shape={geometry.get(keys[0])!.garment!.shape} hex={fill} art={art} label="Футболка з дизайном у 3D" startYaw={START_YAW} turnTo={turnTo} zoom={zoom} onGrab={onGrab} />
}
