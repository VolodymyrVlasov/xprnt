/** A shirt inside an SVG in millimetres: its photo fitted to the measurements, or the drawing where there is no photo. */
import { useEffect, useMemo, useState } from 'react'

import type { GarmentShape } from './model/template'
import { drawPhoto, lookKey, type PhotoLook, type PhotoPicture, readyPicture } from './photoRenderer'
import { ShirtArt } from './ShirtArt'
import type { ShirtSide } from './types'

/** pixels across the shirt: on the screen of an editor and in a thumbnail */
const FULL_PX = 1800
const THUMB_PX = 240

interface Props {
  garment: GarmentShape
  side: ShirtSide
  hex: string
  /** a small picture; the drawing is then only an outline when `plain` */
  thumb?: boolean
  plain?: boolean
  /** the photo is not fitted */
  raw?: boolean
}

export function ShirtView({ garment, side, hex, thumb, plain, raw }: Props) {
  const photo = garment.photos?.[side]
  const look = useMemo<PhotoLook | null>(() => (photo ? { photo, shape: raw ? null : garment.shape, hex, px: thumb ? THUMB_PX : FULL_PX } : null), [photo, garment.shape, hex, thumb, raw])
  const { picture, failed } = usePhoto(look)
  if (!look || failed) return <ShirtArt shape={garment.shape} side={side} hex={hex} plain={plain} />
  return picture && <Photo picture={picture} shadow={!thumb} />
}

/** the shadows of the fabric over a print: seams and folds are seen through it */
export function FabricShade({ garment, side }: { garment: GarmentShape; side: ShirtSide }) {
  const photo = garment.photos?.[side]
  const look = useMemo<PhotoLook | null>(() => (photo ? { photo, shape: garment.shape, hex: '#ffffff', px: FULL_PX, shade: true } : null), [photo, garment.shape])
  const { picture } = usePhoto(look)
  return picture && <Photo picture={picture} />
}

function Photo({ picture: { href, box }, shadow }: { picture: PhotoPicture; shadow?: boolean }) {
  return <image href={href} x={box.x} y={box.y} width={box.w} height={box.h} preserveAspectRatio="none" pointerEvents="none" style={shadow ? { filter: 'drop-shadow(0 5px 7px rgb(0 0 0 / .2))' } : undefined} />
}

/** the last picture stays while the next one is drawn */
function usePhoto(look: PhotoLook | null): { picture: PhotoPicture | null; failed: boolean } {
  const key = look && lookKey(look)
  const [drawn, setDrawn] = useState<{ picture: PhotoPicture | null; failed: string | null }>({ picture: null, failed: null })
  useEffect(() => {
    if (!look || !key) return
    let on = true
    drawPhoto(look).then(
      (picture) => on && setDrawn({ picture, failed: null }),
      () => on && setDrawn({ picture: null, failed: key }),
    )
    return () => {
      on = false
    }
    // the key says everything about the look
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { picture: (key && readyPicture(key)) || drawn.picture, failed: Boolean(key) && drawn.failed === key }
}
