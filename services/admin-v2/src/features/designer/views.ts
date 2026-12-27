/** Views under the drawing of a cup and a canvas: they have one print, so there are no sides to choose from. */
import { circumference, type SideGeometry } from './model/garment'
import { mm } from './model/labels'

export interface ProductView {
  id: string
  title: string
  note: string
  /** of the small picture and of the 3D */
  yaw: number
  /** where new objects are put, mm from the axis */
  x: number
  /** opens the 3D */
  solid?: boolean
}
export function viewsOf(g: SideGeometry): ProductView[] {
  if (g.cup) {
    const x = Math.min(circumference(g.cup) / 4, g.cup.printWidthMm / 2)
    return [
      { id: 'left', title: 'Ручка ліворуч', note: 'Ліва частина', yaw: -Math.PI / 2, x: -x },
      { id: 'middle', title: 'Навпроти ручки', note: 'Середина поля', yaw: 0, x: 0 },
      { id: 'right', title: 'Ручка праворуч', note: 'Права частина', yaw: Math.PI / 2, x },
    ]
  }
  if (g.canvas)
    return [
      { id: 'flat', title: g.canvas.wrapMm ? 'Розгортка' : 'Полотно', note: `${mm(g.zone.w)} × ${mm(g.zone.h)} мм`, yaw: 0, x: 0 },
      { id: 'wall', title: 'На стіні', note: `${mm(g.widthMm)} × ${mm(g.bottomMm)} мм`, yaw: 0.5, x: 0, solid: true },
    ]
  return []
}
