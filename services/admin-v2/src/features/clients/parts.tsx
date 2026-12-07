import { Building2 } from 'lucide-react'

import { initials } from '@/components/order/requisites/helpers'
import { cn } from '@/lib/utils'

const MSG = {
  viber: { l: 'V', c: 'bg-[#7360f2]', title: 'Viber', href: (p: string) => `viber://chat?number=${encodeURIComponent(p.replace(/[^\d+]/g, ''))}` },
  telegram: { l: 'T', c: 'bg-[#2aabee]', title: 'Telegram', href: (p: string) => `https://t.me/${p.startsWith('@') ? p.slice(1) : p.replace(/[^\d+]/g, '')}` },
  whatsapp: { l: 'W', c: 'bg-[#25d366]', title: 'WhatsApp', href: (p: string) => `https://wa.me/${p.replace(/\D/g, '')}` },
} as const

/** Active V / T / W buttons: open the chat in the app (viber://chat, t.me, wa.me). */
export function Messengers({ kinds, phone, telegram }: { kinds: Array<keyof typeof MSG>; phone: string | null; telegram?: string | null }) {
  if (!phone && !telegram) return null
  return (
    <span className="flex gap-1" onClick={(e) => e.stopPropagation()}>
      {kinds.map((k) => {
        const m = MSG[k]
        const target = k === 'telegram' && telegram ? telegram : phone
        return target ? (
          <a key={k} href={m.href(target)} target="_blank" rel="noreferrer" title={`${m.title}: відкрити чат`} aria-label={`${m.title}: відкрити чат`} className={cn('grid size-5 place-items-center rounded-[5px] text-[11px] font-bold text-white no-underline', m.c)}>
            {m.l}
          </a>
        ) : null
      })}
    </span>
  )
}

/** Avatar with the possible-duplicate mark (rounded yellow triangle top right). */
export function ClientAvatar({ name, company, duplicate }: { name: string; company?: boolean; duplicate?: boolean }) {
  return (
    <span className="relative flex-none">
      {company ? (
        <span className="grid size-8 place-items-center rounded-lg bg-muted text-muted-foreground">
          <Building2 className="size-4" />
        </span>
      ) : (
        <span className="grid size-8 place-items-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">{initials(name)}</span>
      )}
      {duplicate && (
        <svg viewBox="0 0 12 11" className="absolute -top-1 -right-1 size-3 text-warning" aria-label="Можливий дубль" role="img">
          <path d="M5.13.5a1 1 0 0 1 1.74 0l4.9 8.5A1 1 0 0 1 10.9 10.5H1.1A1 1 0 0 1 .23 9z" fill="currentColor" />
        </svg>
      )}
    </span>
  )
}
