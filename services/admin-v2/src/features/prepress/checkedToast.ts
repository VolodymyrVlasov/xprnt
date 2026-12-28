import { toast } from 'sonner'

import { PREFLIGHT_LABEL } from './model'
import type { PreflightRow } from './types'

/** the result of a new check in a toast */
export function checkedToast(r: PreflightRow) {
  const description = r.issues[0] && `${r.issues[0].name}: ${r.issues[0].actual}`
  if (r.state === 'error') toast.error('Макет має помилки', { description })
  else toast.success('Макет перевірено', { description: r.state === 'warn' ? description : PREFLIGHT_LABEL[r.state] })
}
