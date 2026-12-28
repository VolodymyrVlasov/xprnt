import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { useIncoming } from './api'

/** Messages of people that arrive while the app is open (Notif-Toasts): a click opens the conversation. The bell keeps only events. */
export function ChatToasts() {
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const items = useIncoming().data
  const known = useRef<Set<string> | null>(null)
  const here = useRef('')
  useEffect(() => {
    here.current = pathname === '/chats' ? decodeURIComponent(search) : ''
  })
  useEffect(() => {
    if (!items) return
    const seen = known.current
    // not about the conversation that is on the screen
    if (seen)
      for (const m of items.filter((x) => !seen.has(x.key) && !here.current.includes(x.id)).slice(0, 3))
        toast(m.title, {
          id: `chat-${m.id}`,
          description: `${m.text} · ${m.sub}`,
          duration: 8000,
          action: { label: 'Відкрити', onClick: () => void navigate(`/chats?tab=${m.tab}&${m.tab === 'clients' ? 'chat' : 'room'}=${encodeURIComponent(m.id)}`) },
        })
    known.current = new Set([...(seen ?? []), ...items.map((x) => x.key)])
  }, [items, navigate])
  return null
}
