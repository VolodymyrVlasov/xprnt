/**
 * Seed of the «Обладнання» section (docs/admin-design/screens/Equip-*.html, 22.12.2026).
 * C4065 and TM-350 are exactly Equip-Card / Equip-Card-Roll; the rest of the card data is MOCK DATA
 * (sensible values, no board), marked `// mock`.
 * Machine and option ids are the ones nomenclature bindings already use (eq-4065 / cmyk40 …).
 */
import { SEED_BRANCHES } from './companies'
import type { Equipment, EquipmentEvent, EquipmentFolder, EquipmentOption } from '@/features/equipment/types'

const C4065_MULT = [7.5, 5.3, 3.6, 3, 2.7, 2.3, 2, 1.8, 1.6, 1.5, 1.4]
const C4065_ROUND = [1, 0.5, 0.5, 0.5, 0.5, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]
const TM_MULT = [4, 3.5, 3, 2.6, 2.4, 2.2, 2, 1.9, 1.8, 1.7, 1.6]
const STEP5 = [5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]
// mock: post-press / cutting price rows
const OP_MULT = [3, 2.6, 2.2, 2, 1.9, 1.8, 1.7, 1.6, 1.5, 1.5, 1.4]

type OptSeed = Partial<EquipmentOption> & Pick<EquipmentOption, 'id' | 'name' | 'cost'>
const opt = (o: OptSeed): EquipmentOption => ({
  required: false,
  toggleable: true,
  maxLengthMm: null,
  currency: 'EUR',
  multipliers: OP_MULT,
  rounding: STEP5,
  ...o,
})

export const EQUIPMENT_FOLDERS: EquipmentFolder[] = [
  { id: 'ef-print', parentId: null, name: 'Друк', order: 0 },
  { id: 'ef-cut', parentId: null, name: 'Порізка', order: 1 },
  { id: 'ef-lam', parentId: null, name: 'Ламінація', order: 2 },
  { id: 'ef-post', parentId: null, name: 'Постдрук', order: 3 },
]

type MachineSeed = Omit<Equipment, 'status' | 'branchId' | 'imageId' | 'description' | 'margins' | 'lengthUnits' | 'trainingMaterials' | 'minW' | 'minH' | 'maxW' | 'maxH' | 'rollMinW' | 'rollMaxW' | 'amortCost' | 'amortUnits' | 'amortCurrency'> &
  Partial<Equipment>

const machine = (m: MachineSeed): Omit<Equipment, 'status'> => ({
  branchId: SEED_BRANCHES[0].id,
  description: '',
  imageId: null,
  minW: null,
  minH: null,
  maxW: null,
  maxH: null,
  rollMinW: null,
  rollMaxW: null,
  margins: { top: 0, bottom: 0, left: 0, right: 0 },
  lengthUnits: [],
  amortCost: null,
  amortCurrency: 'EUR',
  amortUnits: null,
  trainingMaterials: [],
  ...m,
})

export function seedEquipment(): Omit<Equipment, 'status'>[] {
  return [
    // ---- Equip-Card-Roll
    machine({
      id: 'eq-tm350',
      name: 'Canon TM-350',
      shortName: 'TM-350',
      description: 'Пігментний плотер, рулон до 914 мм.',
      folderId: 'ef-print',
      icon: 'printer',
      carrier: 'roll',
      rollMinW: 297,
      rollMaxW: 914,
      margins: { top: 5, bottom: 5, left: 3, right: 3 },
      unit: 'м²',
      amortCost: 4200,
      amortUnits: 30000,
      options: [opt({ id: 'std', name: 'Пігментний 4+0', sides: 1, required: true, toggleable: false, cost: 1.5, multipliers: TM_MULT, rounding: STEP5 })],
      trainingMaterials: [{ id: 'tm-1', type: 'link', title: 'Заправка рулону', url: 'https://youtu.be/xprnt-tm350-roll' }],
    }),
    machine({
      id: 'eq-4700',
      name: 'IDEAL 4700',
      shortName: '4700',
      description: 'Гільйотина до SRA3.', // mock
      folderId: 'ef-cut',
      icon: 'guillotine',
      carrier: 'sheet',
      minW: 50,
      minH: 50,
      maxW: 330,
      maxH: 487,
      unit: 'рез',
      options: [opt({ id: 'format', name: 'Різка у формат', cost: 0.02 })], // mock
    }),
    machine({
      id: 'eq-6560',
      name: 'IDEAL 6560-95',
      shortName: '6560',
      description: 'Гільйотина до A2.', // mock
      folderId: 'ef-cut',
      icon: 'guillotine',
      carrier: 'sheet',
      minW: 50,
      minH: 50,
      maxW: 650,
      maxH: 650,
      unit: 'рез',
      amortCost: 9800, // mock
      amortUnits: 1_500_000,
      options: [opt({ id: 'format', name: 'Різка у формат', cost: 0.02 })], // mock
    }),
    machine({
      id: 'eq-c3070',
      name: 'Konica Minolta C3070',
      shortName: 'KM C3070',
      description: 'Резервна машина цифрового друку SRA3.', // mock
      folderId: 'ef-print',
      icon: 'printer',
      carrier: 'sheet',
      minW: 100,
      minH: 148,
      maxW: 330,
      maxH: 487,
      margins: { top: 4, bottom: 4, left: 4, right: 4 },
      unit: 'клік',
      amortCost: 8900, // mock
      amortUnits: 1_500_000,
      options: [
        opt({ id: 'cmyk40', name: 'CMYK 4+0', sides: 1, cost: 0.05, multipliers: C4065_MULT, rounding: C4065_ROUND }), // mock
        opt({ id: 'cmyk44', name: 'CMYK 4+4', sides: 2, cost: 0.05, multipliers: C4065_MULT, rounding: C4065_ROUND }), // mock
      ],
    }),
    // ---- Equip-Card
    machine({
      id: 'eq-4065',
      name: 'Konica Minolta C4065',
      shortName: 'KM C4065',
      description: 'Основна машина для цифрового друку SRA3 до 350 г/м².',
      folderId: 'ef-print',
      icon: 'printer',
      carrier: 'sheet',
      minW: 100,
      minH: 148,
      maxW: 330,
      maxH: 1300,
      margins: { top: 4, bottom: 4, left: 4, right: 4 },
      lengthUnits: [
        { maxLengthMm: 487, units: 1 },
        { maxLengthMm: 660, units: 2 },
        { maxLengthMm: 900, units: 3 },
        { maxLengthMm: 1300, units: 4 },
      ],
      unit: 'клік',
      amortCost: 13200,
      amortUnits: 2_000_000,
      options: [
        opt({ id: 'cmyk40', name: 'CMYK 4+0', sides: 1, cost: 0.045, multipliers: C4065_MULT, rounding: C4065_ROUND }),
        opt({ id: 'cmyk44', name: 'CMYK 4+4', sides: 2, cost: 0.045, maxLengthMm: 487, multipliers: C4065_MULT, rounding: C4065_ROUND }),
        opt({ id: 'k10', name: 'K 1+0', sides: 1, cost: 0.01, multipliers: C4065_MULT, rounding: C4065_ROUND }),
        opt({ id: 'k11', name: 'K 1+1', sides: 2, cost: 0.01, multipliers: C4065_MULT, rounding: C4065_ROUND }),
      ],
      trainingMaterials: [
        { id: 'c4065-1', type: 'link', title: 'Калібровка', url: 'https://youtu.be/xprnt-c4065-calibration' },
        { id: 'c4065-2', type: 'file', title: 'Інструкція', fileId: 'f-manual', fileName: 'manual.pdf', size: 18 * 1024 * 1024 },
        { id: 'c4065-3', type: 'file', title: 'Заміна барабана', fileId: 'f-drum', fileName: 'drum.pdf', size: 3 * 1024 * 1024 },
      ],
    }),
    machine({
      id: 'eq-c8000w',
      name: 'Xerox C8000W',
      shortName: 'C8000W',
      description: 'Друк білим тонером на кольорових і прозорих матеріалах.', // mock
      folderId: 'ef-print',
      icon: 'printer',
      carrier: 'sheet',
      minW: 100,
      minH: 148,
      maxW: 320,
      maxH: 457,
      margins: { top: 4, bottom: 4, left: 4, right: 4 },
      unit: 'клік',
      amortCost: 11500, // mock
      amortUnits: 800_000,
      options: [
        opt({ id: 'wcmy40', name: 'W+CMY 4+0', sides: 1, cost: 0.12, multipliers: C4065_MULT, rounding: C4065_ROUND }), // mock
        opt({ id: 'wcmy44', name: 'W+CMY 4+4', sides: 2, cost: 0.12, multipliers: C4065_MULT, rounding: C4065_ROUND }), // mock
      ],
    }),
    // ---- post-press, lamination, cutting (mock data)
    machine({
      id: 'eq-creaser',
      name: 'Біговщик',
      shortName: 'Біговщик',
      folderId: 'ef-post',
      icon: 'creaser',
      carrier: 'sheet',
      maxW: 330,
      maxH: 650,
      unit: 'арк',
      options: [opt({ id: 'crease', name: 'Бігування', cost: 0.5, currency: 'UAH' }), opt({ id: 'perf', name: 'Перфорація', cost: 0.5, currency: 'UAH' })],
    }),
    machine({
      id: 'eq-laminator',
      name: 'Ламінатор рулонний',
      shortName: 'Ламінатор',
      folderId: 'ef-lam',
      icon: 'laminator',
      carrier: 'roll',
      rollMinW: 100,
      rollMaxW: 1040,
      unit: 'м',
      options: [opt({ id: 'hot', name: 'Гаряча ламінація', cost: 4, currency: 'UAH' }), opt({ id: 'cold', name: 'Холодна ламінація', cost: 6, currency: 'UAH' })],
    }),
    machine({
      id: 'eq-plotter',
      name: 'Плотер листовий А3',
      shortName: 'Плотер',
      folderId: 'ef-cut',
      icon: 'plotter',
      carrier: 'sheet',
      minW: 210,
      minH: 297,
      maxW: 330,
      maxH: 487,
      margins: { top: 10, bottom: 10, left: 10, right: 10 },
      // constructor: the sticker code counts the cut in metres of contour
      unit: 'м',
      options: [
        opt({ id: 'marks', name: 'Приводка за мітками', required: true, toggleable: false, cost: 1, currency: 'UAH' }),
        opt({ id: 'kiss', name: 'Kiss-cut', cutType: 'kiss', cost: 3, currency: 'UAH' }),
        opt({ id: 'die', name: 'Die-cut', cutType: 'die', cost: 4, currency: 'UAH' }),
        // prices of the real sticker pack order, ₴/m: 6 · 6 · 4 · 4 · 4 · 3 · 2,5 · 2,5 · 2,5 · 2,5 · 1
        opt({ id: 'pack', name: 'Стікерпак', cutType: 'pack', cost: 1, currency: 'UAH', multipliers: [6, 6, 4, 4, 4, 3, 2.5, 2.5, 2.5, 2.5, 1], rounding: Array(11).fill(0.5) }),
      ],
    }),
    // ---- textile (mock): DTF prints on a film roll, DTG on a garment table
    machine({
      id: 'eq-dtf',
      name: 'DTF-принтер',
      shortName: 'DTF',
      description: 'Друк на плівці для перенесення на текстиль. Ширина друку 300 мм, після ремонту — 390 мм.',
      folderId: 'ef-print',
      icon: 'printer',
      carrier: 'roll',
      rollMinW: 300,
      // Володимир, 27.12.2026: the printable width; 390 after the repair
      rollMaxW: 300,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      unit: 'м',
      options: [opt({ id: 'dtf', name: 'DTF', sides: 1, minUnits: 1, cost: 60, currency: 'UAH', multipliers: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], rounding: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] })],
    }),
    machine({
      id: 'eq-dtg',
      name: 'DTG-принтер',
      shortName: 'DTG',
      description: 'Прямий друк на текстилі, стіл 380 × 480 мм.',
      folderId: 'ef-print',
      icon: 'printer',
      carrier: 'sheet',
      minW: 50,
      minH: 50,
      maxW: 380,
      maxH: 480,
      unit: 'м²',
      options: [opt({ id: 'dtg', name: 'DTG', sides: 1, cost: 600, currency: 'UAH', multipliers: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], rounding: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] })],
    }),
    // the plate limits one print of DTF and DTG (Володимир, 27.12.2026)
    machine({
      id: 'eq-press',
      name: 'Термопрес',
      shortName: 'Термопрес',
      description: 'Перенесення DTF і закріплення DTG, плита 390 × 490 мм.',
      folderId: 'ef-post',
      icon: 'press',
      carrier: 'sheet',
      maxW: 390,
      maxH: 490,
      unit: 'шт',
      options: [opt({ id: 'press', name: 'Притискання', cost: 5, currency: 'UAH' })], // mock cost
    }),
    machine({
      id: 'eq-eyelet',
      name: 'Прес люверсів',
      shortName: 'Люверси',
      folderId: 'ef-post',
      icon: 'eyelet',
      carrier: 'sheet',
      unit: 'шт',
      options: [opt({ id: 'eyelet', name: 'Люверс', cost: 2, currency: 'UAH' })],
    }),
    machine({
      id: 'eq-roller',
      name: 'Роликовий різак',
      shortName: 'Ролик',
      folderId: 'ef-cut',
      icon: 'scissors',
      carrier: 'roll',
      rollMinW: 100,
      rollMaxW: 1250,
      unit: 'м',
      options: [opt({ id: 'format', name: 'Різка рулону', cost: 1, currency: 'UAH' })],
    }),
    machine({
      id: 'eq-weeding',
      name: 'Ручна вибірка',
      shortName: 'Вибірка',
      folderId: 'ef-post',
      icon: 'hand',
      carrier: 'sheet',
      unit: 'арк',
      options: [opt({ id: 'weed', name: 'Вибірка облою', cost: 6, currency: 'UAH' }), opt({ id: 'tape', name: 'Монтажна плівка', cost: 8, currency: 'UAH' })],
    }),
  ]
}

/**
 * Xerox C8000W is in repair (Equip-List); C4065 has an earlier breakdown that was repaired (mock).
 * Dates are before the prototype's business «now» (lib/clock DEMO_NOW, 25.11.2026) so new events come last.
 */
export function seedEquipmentEvents(): EquipmentEvent[] {
  return [
    {
      id: 'ev-1',
      equipmentId: 'eq-4065',
      type: 'breakdown',
      comment: 'Замʼяття в дуплексі на щільному папері 300 г/м².',
      photos: [],
      at: '2026-11-10T10:20:00',
      author: 'Олександр Самек',
    },
    {
      id: 'ev-2',
      equipmentId: 'eq-4065',
      type: 'restored',
      comment: 'Замінено ролик подачі дуплекса.',
      photos: [],
      repairCost: 2400,
      currency: 'UAH',
      repairCostUah: 2400,
      at: '2026-11-11T15:05:00',
      author: 'Володимир Власов',
    },
    {
      id: 'ev-3',
      equipmentId: 'eq-c8000w',
      type: 'breakdown',
      comment: 'Білий тонер лягає смугами на всю довжину аркуша, помилка блоку проявки W.',
      photos: [],
      at: '2026-11-24T09:40:00',
      author: 'Олександр Самек',
    },
  ]
}
