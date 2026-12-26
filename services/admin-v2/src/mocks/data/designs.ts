/**
 * Settings of Product Designer. PROVISIONAL numbers: sizes of the shirts, the list of fonts and the defaults of the
 * halftone wait for the shop (docs/admin-design/IMPLEMENTATION_STATUS.md).
 */
import type { DesignSettings } from '@/features/designer/types'

export const designSettings: DesignSettings = {
  fonts: [
    { id: 'inter', name: 'Inter', family: 'Inter Variable', weight: 600 },
    { id: 'montserrat', name: 'Montserrat', family: 'Montserrat Variable', weight: 600 },
    { id: 'oswald', name: 'Oswald', family: 'Oswald Variable', weight: 600 },
    { id: 'lobster', name: 'Lobster', family: 'Lobster', weight: 400 },
  ],
  defaultFontId: 'inter',
  colors: ['#18181b', '#ffffff', '#1f4e46', '#e8912d', '#c0392b', '#2456a6', '#f2c230'],
  defaultCapMm: 30,
  minDpi: 300,
  minCapMm: 2,
  halftone: { shape: 'circle', stepMm: 3, angle: 45, color: '#1f4e46', minStepMm: 1, maxStepMm: 20, minDotMm: 0.5 },
  files: { formats: ['png', 'jpg', 'jpeg', 'pdf'], maxMb: 200 },
  shirt: {
    defaultSize: 'M',
    sizes: {
      XS: { widthMm: 460, lengthMm: 680 },
      S: { widthMm: 490, lengthMm: 700 },
      M: { widthMm: 520, lengthMm: 720 },
      L: { widthMm: 550, lengthMm: 740 },
      XL: { widthMm: 580, lengthMm: 760 },
      XXL: { widthMm: 610, lengthMm: 780 },
    },
    colors: { Біла: '#ffffff', Чорна: '#27272a', Кольорова: '#3b6ea8' },
  },
}
