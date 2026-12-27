/**
 * Settings of Product Designer. PROVISIONAL numbers: the list of fonts and the defaults of the
 * halftone wait for the shop (docs/admin-design/IMPLEMENTATION_STATUS.md).
 */
import type { DesignSettings } from '@/features/designer/types'

/** without what the modules give: the effects and the defaults of the halftone */
export type StoredSettings = Omit<DesignSettings, 'effects' | 'halftone'>
export const seedSettings = (): StoredSettings => ({
  fonts: [
    { id: 'inter', name: 'Inter', family: 'Inter Variable', weight: 600, styles: 'Звичайний, жирний', ukrainian: true, enabled: true },
    { id: 'montserrat', name: 'Montserrat', family: 'Montserrat Variable', weight: 600, styles: 'Напівжирний', ukrainian: true, enabled: true },
    { id: 'oswald', name: 'Oswald', family: 'Oswald Variable', weight: 600, styles: 'Середній, напівжирний', ukrainian: true, enabled: true },
    { id: 'lobster', name: 'Lobster', family: 'Lobster', weight: 400, styles: 'Звичайний', ukrainian: true, enabled: true },
  ],
  defaultFontId: 'inter',
  colors: ['#18181b', '#ffffff', '#1f4e46', '#e8912d', '#c0392b', '#2456a6', '#f2c230'],
  anyColor: true,
  defaultCapMm: 30,
  minDpi: 300,
  lowDpi: 150,
  minCapMm: 2,
  joinMm: 50,
  files: { formats: ['png', 'jpg', 'jpeg', 'pdf', 'svg'], maxMb: 200 },
})
