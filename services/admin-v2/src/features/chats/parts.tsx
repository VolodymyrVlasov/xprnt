import { isSameDay } from 'date-fns'
import { FileText, Paperclip, Search, UserRound, X } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'

import { Avatar } from '@/components/order/requisites/parts'
import { Button } from '@/components/ui/button'
import { fileSize } from '@/lib/format'
import { inputClass } from '@/lib/fieldStyles'
import { cn } from '@/lib/utils'

import type { Channel, ChatFile } from './types'
import { linkHref, splitLinks } from './rules'
import { CHANNEL_LABEL, dayTitle, hm } from './view'

/** a letter on the colour of the channel: no logos */
const MARK: Record<Channel, { letter: string; cls: string }> = {
  telegram: { letter: 'T', cls: 'bg-[#2aabee]' },
  whatsapp: { letter: 'W', cls: 'bg-[#25d366]' },
  viber: { letter: 'V', cls: 'bg-[#7360f2]' },
  instagram: { letter: 'I', cls: 'bg-[#c13584]' },
  email: { letter: '@', cls: 'bg-[#4b5563]' },
}
export function ChannelMark({ channel, size = 20, className }: { channel: Channel; size?: 16 | 20 | 28; className?: string }) {
  return (
    <span aria-label={CHANNEL_LABEL[channel]} role="img" title={CHANNEL_LABEL[channel]} className={cn('grid flex-none place-items-center rounded-sm font-bold text-white', size === 16 ? 'size-4 text-[11px]' : size === 20 ? 'size-5 text-[11px]' : 'size-7 rounded-md text-xs', MARK[channel].cls, className)}>
      {MARK[channel].letter}
    </span>
  )
}

export function PersonAvatar({ name, channel }: { name: string | null; channel?: Channel }) {
  return (
    <span className="relative flex-none">
      {name ? (
        <Avatar name={name} />
      ) : (
        <span className="grid size-8 place-items-center rounded-full bg-secondary text-secondary-foreground">
          <UserRound className="size-4" />
        </span>
      )}
      {channel && <ChannelMark channel={channel} size={16} className="absolute -right-1.5 -bottom-1.5 ring-2 ring-card" />}
    </span>
  )
}

export function SearchField({ value, onChange, label = 'Пошук', placeholder = label, autoFocus }: { value: string; onChange: (v: string) => void; label?: string; placeholder?: string; autoFocus?: boolean }) {
  return (
    <label className="relative block min-w-0 flex-1">
      <Search className="absolute top-3 left-3 size-4 text-muted-foreground" />
      <input autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} className={cn(inputClass, 'pl-9')} />
    </label>
  )
}
export const Unread = ({ n }: { n: number }) => (n > 0 ? <span className="num ml-auto grid h-[18px] min-w-[18px] flex-none place-items-center rounded-sm bg-primary px-1 text-[11px] text-primary-foreground">{n}</span> : null)
export const Empty = ({ children }: { children: React.ReactNode }) => <span className="m-auto px-4 py-8 text-center text-[13px] text-muted-foreground">{children}</span>

/** Text of a message with its links live. */
export const LinkedText = ({ text }: { text: string }) =>
  splitLinks(text).map((p, i) =>
    i % 2 ? (
      <a key={i} href={linkHref(p)} target="_blank" rel="noreferrer" className="break-all underline underline-offset-2">
        {p}
      </a>
    ) : (
      p
    ),
  )

export const FileTile = ({ file }: { file: ChatFile }) => file.preview ? <img src={file.preview} alt={file.name} title={file.name} className="max-h-[220px] max-w-[260px] rounded-md border object-cover" /> : (
  <span className="flex max-w-full min-w-0 items-center gap-2.5 rounded-md border bg-card px-3 py-2 text-foreground">
    <FileText className="size-4 flex-none" />
    <span className="flex min-w-0 flex-col">
      <span className="truncate text-[13px]">{file.name}</span>
      <span className="num text-xs text-muted-foreground">{fileSize(file.size)}</span>
    </span>
  </span>
)

/** The clip: one file for the next message. */
export function AttachButton({ onPick, className }: { onPick: (f: ChatFile) => void; className?: string }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        aria-label="Файл"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onPick({ name: f.name, size: f.size })
          e.target.value = ''
        }}
      />
      <Button variant="ghost" size="icon" className={className} aria-label="Додати файл" title="Додати файл" onClick={() => input.current?.click()}>
        <Paperclip />
      </Button>
    </>
  )
}
/** The file that goes with the next message. */
export const PickedFile = ({ file, onRemove }: { file: ChatFile; onRemove: () => void }) => (
  <span className="flex max-w-full min-w-0 items-center gap-2 self-start">
    <FileTile file={file} />
    <Button variant="ghost" size="icon-sm" aria-label="Прибрати файл" title="Прибрати файл" onClick={onRemove}>
      <X />
    </Button>
  </span>
)

/** Messages by days; opens at the newest and stays there when a new one comes. */
export function Feed<T extends { id: string; at: string }>({ items, jump, children }: { items: T[]; /** the message to show and mark */ jump?: string | null; children: (m: T) => React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const last = items.at(-1)?.id
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [last])
  useLayoutEffect(() => {
    if (jump) box.current?.querySelector(`[data-message="${CSS.escape(jump)}"]`)?.scrollIntoView({ block: 'center' })
  }, [jump])
  return (
    <div ref={box} role="log" aria-label="Повідомлення" className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-5 py-4">
      {items.map((m, i) => (
        <div key={m.id} data-message={m.id} className="flex flex-col gap-3">
          {(i === 0 || !isSameDay(new Date(items[i - 1].at), new Date(m.at))) && <span className="border-b pb-1.5 text-center text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">{dayTitle(m.at)}</span>}
          <div className={cn('-mx-5 flex flex-col px-5 transition-colors duration-500', m.id === jump && 'bg-primary/10 py-2')}>{children(m)}</div>
        </div>
      ))}
    </div>
  )
}
export const SystemLine = ({ text, at }: { text: string; at: string }) => (
  <span className="mx-auto rounded-full border px-3 py-1 text-center text-xs text-muted-foreground">
    {text} · <span className="num">{hm(at)}</span>
  </span>
)
