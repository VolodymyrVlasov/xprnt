/**
 * Rows of a journal under a finger: a tap opens, a long press selects (the menu of the row opens after it).
 * With a mouse nothing changes: a click selects, a double click opens.
 */
const HOLD = 450
const MOVE = 10
let press: { timer: number; at: number; x: number; y: number } | null = null

const stop = () => press && window.clearTimeout(press.timer)

export function rowPress(phone: boolean, select: () => void, open: () => void) {
  if (!phone) return {}
  return {
    onPointerDown: (e: React.PointerEvent) => {
      stop()
      press = { timer: window.setTimeout(select, HOLD), at: e.timeStamp, x: e.clientX, y: e.clientY }
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE) stop()
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onDoubleClick: undefined,
    onClick: (e: React.MouseEvent) => {
      // buttons and links inside the row do their own thing; the end of a long press is not a tap
      if ((e.target as HTMLElement).closest('a, button, input, [role="menu"]')) return
      if (press && e.timeStamp - press.at >= HOLD) return
      open()
    },
  }
}
