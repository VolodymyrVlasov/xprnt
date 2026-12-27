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
export type Neck = 'round' | 'v'
export type Fit = 'straight' | 'waist'
export interface ShirtShape extends Measurements {
  neck: Neck
  fit: Fit
}

export interface GarmentSize extends Measurements {
  size: string
}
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
  updatedAt: string
  updatedBy: string
}
export type GarmentInput = Omit<GarmentTemplate, 'id' | 'updatedAt' | 'updatedBy'>

export type ShirtSide = 'front' | 'back'
