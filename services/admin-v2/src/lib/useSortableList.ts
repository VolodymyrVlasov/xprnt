import { useRef, useState } from 'react'

/**
 * Reorderable list with native drag-and-drop + keyboard (no dnd-kit):
 * drag a row onto another; or focus the handle → Space take, ↑ / ↓ move, Space drop, Esc cancel.
 * Used by dashboard customize, journal columns and constructor parameters.
 */
export function useSortableList<T extends string>({
  ids,
  onMove,
  label,
}: {
  ids: T[]
  /** move `id` to position `to` (0-based, in the list without it) */
  onMove: (id: T, to: number) => void
  label: (id: T) => string
}) {
  const [dragId, setDragId] = useState<T | null>(null)
  const [overId, setOverId] = useState<T | null>(null)
  const [grabbed, setGrabbed] = useState<T | null>(null)
  const [announce, setAnnounce] = useState('')
  const origin = useRef<number>(-1)

  const move = (id: T, to: number) => {
    const clamped = Math.max(0, Math.min(ids.length - 1, to))
    onMove(id, clamped)
    setAnnounce(`«${label(id)}» — позиція ${clamped + 1} з ${ids.length}`)
  }

  const itemProps = (id: T) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      setDragId(id)
      e.dataTransfer.effectAllowed = 'move'
    },
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault()
      if (overId !== id) setOverId(id)
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      if (dragId && dragId !== id) move(dragId, ids.indexOf(id))
      setDragId(null)
      setOverId(null)
    },
    onDragEnd: () => {
      setDragId(null)
      setOverId(null)
    },
  })

  const handleProps = (id: T) => ({
    'aria-label': `Перемістити «${label(id)}»`,
    'aria-roledescription': 'перетягуваний елемент',
    'aria-pressed': grabbed === id,
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      const idx = ids.indexOf(id)
      if (e.key === ' ') {
        e.preventDefault()
        if (grabbed) {
          setGrabbed(null)
          setAnnounce(`«${label(id)}» покладено на позицію ${idx + 1}`)
        } else {
          origin.current = idx
          setGrabbed(id)
          setAnnounce(`«${label(id)}» взято. ↑ / ↓ — перемістити, Пробіл — покласти, Esc — скасувати`)
        }
      } else if (grabbed === id && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        move(id, idx + (e.key === 'ArrowUp' ? -1 : 1))
        const el = e.currentTarget
        requestAnimationFrame(() => el.focus())
      } else if (e.key === 'Escape' && grabbed === id) {
        e.preventDefault()
        e.stopPropagation()
        if (origin.current >= 0) onMove(id, origin.current)
        setGrabbed(null)
        setAnnounce('Переміщення скасовано')
      }
    },
  })

  return {
    itemProps,
    handleProps,
    isDragging: (id: T) => dragId === id,
    /** show the drop line above this row */
    isOver: (id: T) => overId === id && dragId !== null && dragId !== id,
    isGrabbed: (id: T) => grabbed === id,
    announce,
  }
}

/** Helper for onMove implementations: array with `id` moved to index `to`. */
export function moveItem<T>(list: T[], pick: (x: T) => boolean, to: number): T[] {
  const item = list.find(pick)
  if (!item) return list
  const rest = list.filter((x) => !pick(x))
  rest.splice(to, 0, item)
  return rest
}
