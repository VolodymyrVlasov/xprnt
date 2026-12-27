/**
 * Product Designer (boards Pd-*, docs/admin-design/specs/27-designer.md). Mock contract — camelCase, ours until
 * design-service publishes its schema. All sizes are millimetres of the print.
 */
import type { FilePreflight, PlaceKey } from '@/features/constructor/types'

export type { FilePreflight, PlaceKey }

export type DotShape = 'circle' | 'square' | 'line'
export interface Halftone {
  shape: DotShape
  /** distance between the centres, mm; stays when the image is resized */
  stepMm: number
  angle: number
  /** null — every dot takes the colour of its place */
  color: string | null
}

/**
 * x — the centre from the axis of the product, plus to the right of the viewer; y — the centre from the
 * neck, on a sleeve from the top of the print zone. w, h — before the rotation.
 */
interface Box {
  id: string
  x: number
  y: number
  w: number
  h: number
  /** degrees, clockwise */
  rot: number
}
export interface ImageObject extends Box {
  type: 'image'
  name: string
  fileId: string
  size: number
  preflight?: FilePreflight | null
  /** the original always stays */
  url: string
  /** null — a vector file, any size prints sharp */
  pxW: number | null
  pxH: number | null
  keepRatio: boolean
  /** the version without the background */
  cutUrl: string | null
  halftone: Halftone | null
}
export type TextAlign = 'left' | 'center' | 'right'
export interface TextObject extends Box {
  type: 'text'
  text: string
  fontId: string
  /** height of a capital letter, mm; w and h follow from it */
  capMm: number
  align: TextAlign
  color: string
}
/** the simplified editor of the manager: a rectangle of the print; with a layout it has the proportions of the file */
export interface FrameObject extends Box {
  type: 'frame'
  file: (DesignFile & { preflight: FilePreflight | null }) | null
}
export type DesignObject = ImageObject | TextObject | FrameObject

/** array order = from the bottom layer to the top one */
export type DesignSides = Partial<Record<PlaceKey, DesignObject[]>>
export interface Design {
  id: string
  sides: DesignSides
  updatedAt: string
}

export interface DesignFile {
  id: string
  name: string
  size: number
  url: string
  pxW: number | null
  pxH: number | null
  /** own size of a vector file, mm */
  wMm: number | null
  hMm: number | null
}

export interface DesignFont {
  id: string
  name: string
  family: string
  weight: number
}
/** GET /designs/settings: nothing of it is written in the code of the editor */
export interface DesignSettings {
  fonts: DesignFont[]
  defaultFontId: string
  colors: string[]
  defaultCapMm: number
  /** below it — a warning, the order is still possible */
  minDpi: number
  minCapMm: number
  halftone: Halftone & { minStepMm: number; maxStepMm: number; minDotMm: number }
  files: { formats: string[]; maxMb: number }
  /** width under the arms and full length of every size */
  shirt: { defaultSize: string; sizes: Record<string, { widthMm: number; lengthMm: number }> }
}
