/**
 * Drying time («Відлежування») — plain TS, no React (to be ported to calculator-service).
 * It belongs to the material or the coating, never to equipment: polyester self-adhesive rests ≥ 12 h
 * after print (static), cold lamination rests rolled 3–4 h. The pause before post-press is the maximum.
 */

/** effective drying of an item: its own value, else the group's */
export function itemDry(item: { dryHours: number | null }, group: { dryHours: number }): number {
  return item.dryHours ?? group.dryHours
}

/** pause before post-press = max(drying of the material, drying of every coating of the product) */
export function productDry(material: number, coatings: number[]): number {
  return Math.max(0, material, ...coatings)
}
