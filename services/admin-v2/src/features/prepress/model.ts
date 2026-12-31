import type { ImpositionState, PreflightState, Turn } from './types'

export const PREFLIGHT_LABEL: Record<PreflightState, string> = { error: 'Помилка', warn: 'Попередження', ok: 'Без помилок', approved: 'Погоджено' }
export const PREFLIGHT_STATES: PreflightState[] = ['error', 'warn', 'ok', 'approved']
export const IMPOSITION_LABEL: Record<ImpositionState, string> = { ready: 'Готово', error: 'Помилка', waiting: 'Чекає макет' }
export const IMPOSITION_STATES: ImpositionState[] = ['ready', 'error', 'waiting']
export const TURN_LABEL: Record<Turn, string> = { auto: 'Авто', straight: 'Без повороту', turned: 'З поворотом' }
/** the reason of an approval is read later in the history of the order */
export const REASON_MIN = 5
export const canPrepress = (roles: string[]) => roles.includes('prepress') || roles.includes('admin')
export const percent = (v: number) => `${String(v).replace('.', ',')} %`
