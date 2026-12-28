import { History, Search, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'

import { Kbd } from '@/components/shared/Kbd'
import { Button } from '@/components/ui/button'
import { useCurrentUser } from '@/features/auth/authStore'
import { MIN_CHARS, type SearchFrom } from '@/features/search/types'
import { plural } from '@/lib/format'
import { useUiStore } from '@/lib/uiStore'
import { cn } from '@/lib/utils'

import { pageTitle } from './pageTitle'

const RECENT_LIMIT = 5
const DEFAULT_RECENT = ['W-2477', '20450876543210', 'Сінергія Мед']
const MONO = /^[A-ZА-Я]-\d+$|^\d{6,}$/

function recentKey(userId: string) {
  return `xprnt-recent-search:${userId}`
}

function loadRecent(userId: string): string[] {
  try {
    const raw = localStorage.getItem(recentKey(userId))
    return raw ? (JSON.parse(raw) as string[]) : DEFAULT_RECENT
  } catch {
    return DEFAULT_RECENT
  }
}

/**
 * Global search (logic/02-layout.md): the header icon expands into a 420 px field (150 ms),
 * ⌘K / Ctrl+K opens it, Esc collapses. Under 4 characters — hint + recent searches.
 * From the 4th one the results replace the page (/search?q=); Esc or × goes back to it.
 * Mounted with key={user.id}, so recent searches reload when the user changes.
 */
export function GlobalSearch() {
  const user = useCurrentUser()
  const navigate = useNavigate()
  const { pathname, state } = useLocation()
  const [params] = useSearchParams()
  const onResults = pathname === '/search'
  const shown = onResults ? (params.get('q') ?? '') : ''
  const titleOverride = useUiStore((s) => s.pageTitle)
  const [open, setOpen] = useState(onResults)
  const [query, setQuery] = useState(shown)
  const [recent, setRecent] = useState(() => loadRecent(user.id))
  // a result was opened, or «Завершити пошук» pressed: the field folds back
  const [wasOnResults, setWasOnResults] = useState(onResults)
  if (wasOnResults !== onResults) {
    setWasOnResults(onResults)
    setOpen(onResults)
    setQuery(onResults ? query || shown : '')
  }
  const inputRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  // The field mounts with autoFocus (focus in the same commit, no frame gap for fast typists);
  // if it is already open, just refocus it with the caret at the end.
  const openSearch = useCallback(() => {
    setOpen(true)
    const el = inputRef.current
    if (el) {
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    setQuery('')
    if (!onResults) return
    // the results are one step of the history; opened by a link they have nothing behind
    if (state) navigate(-1)
    else navigate('/dashboard', { replace: true })
  }, [navigate, onResults, state])

  // ⌘K / Ctrl+K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        openSearch()
      }
      if (e.key === 'Escape' && onResults && !e.defaultPrevented) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openSearch, close, onResults])

  // From the 4th character (debounce 250 ms) the results replace the page.
  useEffect(() => {
    const q = query.trim()
    if (q.length < MIN_CHARS || q === shown) return
    const t = window.setTimeout(() => {
      const from: SearchFrom = { title: titleOverride ?? pageTitle(pathname) }
      navigate(`/search?q=${encodeURIComponent(q)}`, { replace: onResults, state: onResults ? state : from })
      setRecent((prev) => {
        const next = [q, ...prev.filter((r) => r !== q)].slice(0, RECENT_LIMIT)
        localStorage.setItem(recentKey(user.id), JSON.stringify(next))
        return next
      })
    }, 250)
    return () => window.clearTimeout(t)
  }, [query, user.id, shown, onResults, pathname, state, titleOverride, navigate])

  const left = Math.max(0, MIN_CHARS - query.trim().length)

  return (
    <div
      ref={boxRef}
      className={cn('relative h-9 flex-none transition-[width] duration-150 ease-out', open ? 'w-[420px] phone:absolute phone:inset-x-0 phone:top-0 phone:z-40 phone:flex phone:h-14 phone:w-full phone:items-center phone:bg-background phone:px-3' : 'w-9')}
      onBlur={(e) => {
        if (!onResults && !boxRef.current?.contains(e.relatedTarget as Node | null)) close()
      }}
    >
      {!open ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Глобальний пошук"
          title="Пошук · ⌘K"
          aria-keyshortcuts="Meta+K Control+K"
          onClick={openSearch}
        >
          <Search />
        </Button>
      ) : (
        <>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 phone:left-5.5 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                close()
              }
            }}
            aria-label="Глобальний пошук"
            className="h-9 w-full rounded-md border border-ring bg-background pr-[72px] pl-8 text-sm shadow-[0_0_0_2px_var(--background),0_0_0_4px_var(--ring)] outline-none phone:h-10 phone:shadow-none placeholder:text-muted-foreground"
            placeholder="Пошук"
          />
          <span className="absolute top-1/2 right-1.5 phone:right-4.5 flex -translate-y-1/2 items-center gap-1">
            {query && (
              <Button
                variant="ghost"
                size="icon-xs"
                className="phone:hidden"
                aria-label="Очистити пошук"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => (onResults ? close() : setQuery(''))}
              >
                <X />
              </Button>
            )}
            <span className="phone:hidden">
              <Kbd>Esc</Kbd>
            </span>
            <Button variant="ghost" size="icon-sm" className="hidden phone:inline-flex" aria-label="Закрити пошук" onMouseDown={(e) => e.preventDefault()} onClick={close}>
              <X />
            </Button>
          </span>

          {left > 0 && (
            <div
              aria-label="Підказки пошуку"
              className="absolute top-[calc(100%+4px)] right-0 z-50 w-[420px] phone:inset-x-2 phone:top-full phone:w-auto rounded-lg border bg-popover text-popover-foreground shadow-md"
            >
              <div className="flex items-center gap-2 border-b px-3 py-2.5">
                <Search className="size-4 flex-none text-muted-foreground" />
                <span className="text-[13px] leading-[18px] text-muted-foreground">
                  Введіть ще{' '}
                  <b className="text-foreground">
                    {left} {plural(left, ['символ', 'символи', 'символів'])}
                  </b>{' '}
                  — результати відкриються замість поточного екрана
                </span>
              </div>
              {recent.length > 0 && (
                <div className="p-1">
                  <div className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">Недавні пошуки</div>
                  {recent.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setQuery(r)
                        inputRef.current?.focus()
                      }}
                      className="flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
                    >
                      <History className="size-4 flex-none text-muted-foreground" />
                      <span className={cn(MONO.test(r) && 'mono')}>{r}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex items-center gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
                <span>Шукаємо за номером замовлення, клієнтом, телефоном, ТТН</span>
                <span className="ml-auto whitespace-nowrap phone:hidden">
                  <Kbd>Esc</Kbd> закрити
                </span>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
