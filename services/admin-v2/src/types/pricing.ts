/** Prices of a ready product (Price, Price-NewSheet). Mock contract — to be confirmed with the backend. */
export interface PriceSheet {
  id: string
  /** yyyy-MM-dd */
  from: string
  to: string | null
  /** cost per unit, € */
  cost: number
  /** EUR/UAH */
  rate: number
  /** round to N ₴ */
  rounding: number
  /** multiplier per quantity tier */
  multipliers: number[]
  by: string
  comment: string
  /** price of the 1+ tier, ₴ */
  first_price: number
}

export interface ProductPricing {
  sku: string
  name: string
  article: string
  code: string
  category: string
  cost_note: string
  tiers: number[]
  sheets: PriceSheet[]
}
