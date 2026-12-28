import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { rowPress } from './rowPress'

const at = (timeStamp: number, clientX = 100, clientY = 100) => ({ timeStamp, clientX, clientY, target: { closest: () => null } }) as never

describe('rowPress', () => {
  beforeEach(() => {
    vi.stubGlobal('window', globalThis)
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const row = () => {
    const select = vi.fn()
    const open = vi.fn()
    return { select, open, on: rowPress(true, select, open) as unknown as Record<'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onClick', (e: never) => void> }
  }

  it('adds nothing with a mouse', () => expect(rowPress(false, vi.fn(), vi.fn())).toEqual({}))

  it('a tap opens', () => {
    const r = row()
    r.on.onPointerDown(at(0))
    r.on.onPointerUp(at(80))
    r.on.onClick(at(80))
    vi.advanceTimersByTime(1000)
    expect(r.open).toHaveBeenCalledOnce()
    expect(r.select).not.toHaveBeenCalled()
  })

  it('a long press selects and does not open', () => {
    const r = row()
    r.on.onPointerDown(at(0))
    vi.advanceTimersByTime(500)
    r.on.onPointerUp(at(500))
    r.on.onClick(at(500))
    expect(r.select).toHaveBeenCalledOnce()
    expect(r.open).not.toHaveBeenCalled()
  })

  it('scrolling is not a long press', () => {
    const r = row()
    r.on.onPointerDown(at(0))
    r.on.onPointerMove(at(50, 100, 140))
    vi.advanceTimersByTime(1000)
    expect(r.select).not.toHaveBeenCalled()
  })
})
