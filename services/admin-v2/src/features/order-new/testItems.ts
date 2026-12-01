import type { OrderItem } from '@/components/order/types'

/** Mock items for the «+ Додати» stub (prompt 3 replaces it with the calculator). Copied from Order-New. */
const TEMPLATES: Array<Omit<OrderItem, 'id'>> = [
  {
    name: 'Листівки А6, крейдований 300 г/м²',
    params: '105 × 148 мм · 4+4 · УФ-лак вибірковий · гільйотина',
    qty: 2000,
    unit: 'шт',
    price: 8900,
    discount: 0,
    layoutOk: true,
    preflightOk: true,
    imposeOk: false,
    materials: [
      { name: 'Папір крейдований 300 г/м² · SRA3', qty: '520 арк.' },
      { name: 'Друк 4+4 · цифровий', qty: '520 арк. SRA3' },
      { name: 'УФ-лак вибірковий', qty: '520 арк.' },
      { name: 'Різка на гільйотині', qty: '2 000 шт' },
    ],
    files: { layout: 'postcards_a6_v3.pdf', imposition: null },
    minutes: 70,
  },
  {
    name: 'Наліпка кругла, плівка біла глянцева',
    params: 'Ø 50 мм · 4+0 · ламінація матова · плотерна порізка',
    qty: 1000,
    unit: 'шт',
    price: 2140,
    discount: 0,
    layoutOk: false,
    preflightOk: false,
    imposeOk: false,
    materials: [
      { name: 'Плівка самоклеюча біла глянцева · Raflatac', qty: '3,42 м²' },
      { name: 'Друк 4+0 · цифровий', qty: '42 арк. SRA3' },
      { name: 'Ламінація матова 30 мкм', qty: '3,42 м²' },
      { name: 'Плотерна порізка по контуру', qty: '1 000 шт' },
    ],
    files: { layout: null, imposition: null, cutting: null, map: null },
    minutes: 50,
  },
  {
    name: 'Візитки 90 × 50 мм, Splendorgel 300 г/м²',
    params: '90 × 50 мм · 4+4 · ламінація soft-touch · гільйотина',
    qty: 500,
    unit: 'шт',
    price: 1250,
    discount: 0,
    layoutOk: true,
    preflightOk: true,
    imposeOk: true,
    materials: [
      { name: 'Splendorgel 300 г/м² · SRA3', qty: '24 арк.' },
      { name: 'Друк 4+4 · цифровий', qty: '24 арк. SRA3' },
      { name: 'Ламінація soft-touch', qty: '24 арк.' },
    ],
    files: { layout: 'vizytky_front_back.pdf', imposition: 'O-new_3 - SPL300 4+4 - 90×50 мм (500 шт) - 24 арк.pdf' },
    minutes: 35,
  },
]

let n = 0
export function makeTestItem(): OrderItem {
  const t = TEMPLATES[n++ % TEMPLATES.length]
  return { ...t, id: crypto.randomUUID(), materials: t.materials.map((m) => ({ ...m })), files: { ...t.files } }
}
