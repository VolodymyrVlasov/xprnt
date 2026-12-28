/**
 * «Лекала»: measurements of a T-shirt per size, the picture and the 3D view are built from them (boards Tpl-*,
 * docs/admin-design/specs/28-garments.md). Mock contract, camelCase. All sizes are millimetres.
 */
export interface Measurements {
  /** under the arms, from edge to edge */
  width: number
  /** from the highest point of the shoulder to the hem */
  length: number
  /** between the seams of the sleeves */
  shoulder: number
  neckWidth: number
  /** from the highest point of the shoulder to the lower edge of the collar, front */
  neckDepth: number
  /** along the top, from the seam to the hem */
  sleeveLength: number
  /** of the hem folded in two */
  sleeveWidth: number
}
export type MeasureKey = keyof Measurements
/** of a fitted shirt only, from edge to edge; without them the waist is a little narrower than the chest */
export interface FitMeasurements {
  waist?: number
  hem?: number
}
export type Neck = 'round' | 'v'
export type Fit = 'straight' | 'waist'
export interface ShirtShape extends Measurements, FitMeasurements {
  neck: Neck
  fit: Fit
}

export interface GarmentSize extends Measurements, FitMeasurements {
  size: string
}

/** points of the shirt on its photo, the left half; what each of them is — SAMPLE_MARKS of model/photo.ts */
export type MarkKey =
  | 'tip' | 'N' | 'ci' | 'co' | 'ib' | 'ob' | 'bt'
  | 'S' | 'K1' | 'K2' | 'cs1' | 'cs2' | 'ce1' | 'ce2' | 'st' | 'su'
  | 'a1' | 'a2' | 'a3' | 'P1' | 'P' | 'b1' | 'b2' | 'b3' | 'b4' | 'h1' | 'H' | 'hs' | 'hb'
  | 'c1' | 'c2' | 'c3' | 'c4' | 'n1' | 'n2'
export type Marks = Record<MarkKey, readonly [number, number]>
/** a photo of the white shirt of this model without its background; colours are laid over it */
export interface GarmentPhoto {
  url: string
  /** the uploaded file */
  name: string
  pxW: number
  pxH: number
  /** which size was photographed: its width gives the scale */
  size: string
  /** pixels */
  marks: Marks
  /** marks that are in their place and who put them; the others are only a guess. Missing — all of them were put by hand */
  placed?: Partial<Record<MarkKey, 'hand' | 'file'>>
  /** the label in the neck keeps its own colours: x, y, w, h, pixels */
  label?: readonly [number, number, number, number]
}
/** points of one side from a file: per cent of the frame of the shirt in the photo, from its left upper corner */
export type SidePoints = Partial<Record<MarkKey, readonly [number, number]>>
export interface GarmentTemplate {
  id: string
  name: string
  /** nomenclature: the group and the values of its characteristics the template belongs to, {Модель: 'Класична', …} */
  groupId: string
  attributes: Record<string, string>
  neck: Neck
  fit: Fit
  /** in the order of the nomenclature, small to large */
  sizes: GarmentSize[]
  /** a side without a photo is drawn from the measurements */
  photos?: Partial<Record<ShirtSide, GarmentPhoto>>
  /** points imported before the photo of their side: they are placed as soon as it is added */
  points?: Partial<Record<ShirtSide, SidePoints>>
  updatedAt: string
  updatedBy: string
}
export type GarmentInput = Omit<GarmentTemplate, 'id' | 'updatedAt' | 'updatedBy'>
/** POST /garment-templates/import; without an id a new template is made */
export interface GarmentImport {
  items: { id?: string; template: GarmentInput }[]
}

export type ShirtSide = 'front' | 'back'
