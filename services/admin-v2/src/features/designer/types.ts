/**
 * Product Designer (boards Pd-*, docs/admin-design/specs/27-designer.md). Mock contract — camelCase, ours until
 * design-service publishes its schema. All sizes are millimetres of the print.
 */
import type { FilePreflight, PlaceKey } from '@/features/constructor/types'
import type { DesignEffect, ModuleValues } from '@/features/modules/types'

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
 * x — the centre from the axis of the product, plus to the right of the viewer; y — the centre from the zero of the
 * side: the neck, the top of a sleeve, the top of the print field of a cup or of the face of a canvas.
 * w, h — before the rotation.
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
/** the contour of one sticker of a pack; the picture fills it */
export interface StickerCut {
  shape: 'rect' | 'round' | 'circle'
  /** of rounded corners, mm */
  radius: number
}
export interface ImageObject extends Box {
  type: 'image'
  cut?: StickerCut | null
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
  /** the result of a connected module; it replaces the picture until it is taken off */
  made?: { moduleId: string; name: string; url: string; values: ModuleValues } | null
  halftone: Halftone | null
}
export type TextAlign = 'left' | 'center' | 'right'
/** the line the letters stand on; a straight one has no curve */
export type TextCurve =
  /** degrees between the ends, plus — up like a rainbow, minus — down like a smile */
  | { kind: 'arc'; bend: number }
  /** by the bottom edge of the letters of the first line; the second line runs along the bottom, also readable */
  | { kind: 'circle'; diameterMm: number }
export interface TextObject extends Box {
  type: 'text'
  text: string
  fontId: string
  /** height of a capital letter, mm; w and h follow from it */
  capMm: number
  align: TextAlign
  color: string
  curve?: TextCurve | null
  /** added between the letters, % of the height of a capital letter */
  tracking?: number
}
/** the simplified editor of the manager: one print, a rectangle; with a layout it has the proportions of the file */
export interface FrameObject extends Box {
  type: 'frame'
  file: (DesignFile & { preflight: FilePreflight | null }) | null
}
export type DesignObject = ImageObject | TextObject | FrameObject

/** array order = from the bottom layer to the top one */
export type DesignSides = Partial<Record<PlaceKey, DesignObject[]>>
/** the sides of a stretched canvas: the picture goes on, the face is mirrored, or one colour */
export type CanvasEdges = { mode: 'image' | 'mirror' } | { mode: 'color'; color: string }
export interface DesignBody {
  sides: DesignSides
  edges?: CanvasEdges
}
export interface Design extends DesignBody {
  id: string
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
  /** «Звичайний, жирний»: read from the files */
  styles: string
  /** Є І Ї Ґ are in the file */
  ukrainian: boolean
  enabled: boolean
  /** an uploaded font; the built-in ones are part of the application */
  url?: string
}
/** GET /designs/settings: nothing of it is written in the code of the editor */
export interface DesignSettings {
  /** the order of the list in the editor. Fonts switched off stay here: old designs are still printed with them */
  fonts: DesignFont[]
  defaultFontId: string
  colors: string[]
  /** «+» beside the colours */
  anyColor: boolean
  defaultCapMm: number
  /** good quality; below it — a note, the order is still possible */
  minDpi: number
  /** below it the quality is called low */
  lowDpi: number
  minCapMm: number
  /** two objects further apart are printed separately */
  joinMm: number
  halftone: Halftone & { minStepMm: number; maxStepMm: number; minDotMm: number }
  files: { formats: string[]; maxMb: number }
  /** modules of «Обробка зображення» that are switched on, in the order of the buttons */
  effects: DesignEffect[]
}
