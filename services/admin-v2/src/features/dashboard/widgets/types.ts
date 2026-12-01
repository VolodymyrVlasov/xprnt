import type { WidgetWidth } from '@/types'

import type { Period } from '../period'
import type { EditProps } from './WidgetCard'

export interface WidgetProps {
  w: WidgetWidth
  edit: EditProps
  /** Global dashboard period */
  period: Period
  setPeriod: (p: Period) => void
}
