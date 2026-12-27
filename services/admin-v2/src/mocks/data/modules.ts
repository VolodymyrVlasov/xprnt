/** Built-in modules and the programs that «answer» in the mock. PROVISIONAL: the contract is ours until there is a backend. */
import { BACKGROUND_ID, HALFTONE_ID, type ModuleManifest, type ModuleParam, type SystemModule } from '@/features/modules/types'

const SHAPE: ModuleParam = {
  key: 'shape',
  label: 'Форма точки',
  type: 'select',
  options: [
    { value: 'circle', label: 'Круг' },
    { value: 'square', label: 'Квадрат' },
    { value: 'line', label: 'Лінія' },
  ],
  default: 'circle',
}
const num = (key: string, label: string, unit: string, min: number, max: number, value: number): ModuleParam => ({ key, label, type: 'number', unit, min, max, default: value })
const values = (params: ModuleParam[]) => Object.fromEntries(params.map((p) => [p.key, p.default]))

const HALFTONE: ModuleParam[] = [
  SHAPE,
  num('stepMm', 'Крок точок', 'мм', 1, 20, 3),
  num('angle', 'Кут сітки', '°', 0, 90, 45),
  num('minStepMm', 'Найменший крок', 'мм', 0.5, 5, 1),
  num('minDotMm', 'Найменша точка', 'мм', 0.1, 2, 0.5),
  {
    key: 'colors',
    label: 'Кольори',
    type: 'select',
    options: [
      { value: 'picture', label: 'Кольори малюнка' },
      { value: 'single', label: 'Один колір' },
    ],
    default: 'picture',
  },
]
const PREFLIGHT: ModuleParam[] = [num('lowDpi', 'Найменша якість', 'dpi', 72, 300, 150), { key: 'emptyFile', label: 'Зупиняти порожній файл', type: 'switch', default: true }]
const CHECKED = '2026-12-28T07:14:00.000Z'
const builtin = (id: string, name: string, place: SystemModule['place'], source: string, params: ModuleParam[] = []): SystemModule => ({ id, name, version: '1.0', place, params, builtin: true, source, enabled: true, status: 'works', values: values(params), hasKey: false, checkedAt: CHECKED })

export const seedModules = (): SystemModule[] => [
  builtin(HALFTONE_ID, 'Напівтоновий растр', 'image', 'Вбудований', HALFTONE),
  builtin(BACKGROUND_ID, 'Видалення фону', 'image', 'Вбудований, спрощений'),
  builtin('preflight', 'Перевірка файлів', 'preflight', 'Вбудований, спрощений', PREFLIGHT),
  builtin('imposition', 'Спуск на аркуш', 'imposition', 'Вбудований'),
  { id: 'roll', name: 'Розкладка DTF', version: '', place: 'roll', params: [], builtin: false, source: '', enabled: false, status: 'off', values: {}, hasKey: false, checkedAt: null },
]

/** the port of the address → what the program there answers */
export const PROGRAMS: Record<string, ModuleManifest> = {
  '8090': {
    name: 'Растр для футболок',
    version: '0.3',
    place: 'image',
    params: [
      { ...SHAPE, options: [{ value: 'circle', label: 'Круг' }, { value: 'square', label: 'Квадрат' }, { value: 'line', label: 'Лінія' }, { value: 'ellipse', label: 'Еліпс' }] } as ModuleParam,
      num('stepMm', 'Крок точок', 'мм', 1, 10, 3),
      num('angle', 'Кут сітки', '°', 0, 90, 45),
      { key: 'transparent', label: 'Прозорий фон', type: 'switch', default: true },
    ],
  },
  '8091': { name: 'Фон геть', version: '0.1', place: 'image', params: [] },
  '8092': { name: 'Префлайт друкарні', version: '0.2', place: 'preflight', params: PREFLIGHT },
  '8093': { name: 'Імпозинг друкарні', version: '0.1', place: 'imposition', params: [num('gapMm', 'Проміжок', 'мм', 0, 20, 3)] },
  '8094': { name: 'Розкладка DTF', version: '0.1', place: 'roll', params: [num('gapMm', 'Проміжок', 'мм', 0, 50, 5)] },
}
