import { ExternalLink, FileText, Image, Link2 } from 'lucide-react'
import { Fragment, useState } from 'react'

import { Segmented } from '@/components/shared/Segmented'
import { Button } from '@/components/ui/button'
import { fileSize } from '@/lib/format'

import { ChannelMark, Empty } from './parts'
import { type Attachments, linkHref, type SentMessage } from './rules'
import { monthTitle, shortTime } from './view'

type Kind = keyof Attachments
const EMPTY: Record<Kind, string> = { media: 'Фото й відео немає', files: 'Файлів немає', links: 'Посилань немає' }

/** «Медіа й файли» (Chat-Media): what was sent in the conversation, with a client in every channel; a click shows the message. */
export function SentPanel({ sent, onJump }: { sent: Attachments; onJump: (m: SentMessage) => void }) {
  // opens at the first kind that has something
  const [kind, setKind] = useState<Kind>(() => (['media', 'files', 'links'] as const).find((k) => sent[k].length > 0) ?? 'media')
  const label = (name: string, n: number) => (
    <>
      {name} {n > 0 && <span className="num">{n}</span>}
    </>
  )
  const items = kind === 'links' ? sent.links : sent[kind].map((message) => ({ message, link: '' }))
  const monthOf = (x: (typeof items)[number]) => monthTitle(x.message.at)
  const months = [...new Set(items.map(monthOf))].map((month) => ({ month, list: items.filter((x) => monthOf(x) === month) }))
  return (
    <>
      <div className="flex-none border-b px-4 py-2">
        <Segmented<Kind>
          ariaLabel="Що показати"
          value={kind}
          onChange={setKind}
          className="w-full [&>button]:flex-1 [&>button]:justify-center [&>button]:px-1"
          options={[
            { value: 'media', label: label('Медіа', sent.media.length) },
            { value: 'files', label: label('Файли', sent.files.length) },
            { value: 'links', label: label('Посилання', sent.links.length) },
          ]}
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        {items.length === 0 && <Empty>{EMPTY[kind]}</Empty>}
        {months.map(({ month, list }) => (
          <Fragment key={month}>
            <h2 className="m-0 px-4 pt-3 pb-2 text-xs font-semibold text-muted-foreground">{month}</h2>
            {kind === 'media' ? (
              <div className="grid grid-cols-3 gap-1 px-4">
                {list.map(({ message: m }) => (
                  <button key={m.id} type="button" title={`${m.file!.name} · ${shortTime(m.at)}`} aria-label={`${m.file!.name}: показати повідомлення`} onClick={() => onJump(m)} className="relative grid aspect-square cursor-pointer place-items-center overflow-hidden rounded-md border bg-muted p-0 text-muted-foreground hover:opacity-85">
                    {m.file!.preview ? <img src={m.file!.preview} alt="" className="size-full object-cover" /> : <Image className="size-5" />}
                    {m.channel && <ChannelMark channel={m.channel} size={16} className="absolute right-1 bottom-1" />}
                  </button>
                ))}
              </div>
            ) : (
              list.map(({ message: m, link }, i) => (
                <div key={`${m.id}-${i}`} className="flex items-center border-b pr-2 hover:bg-accent/60">
                  <button type="button" title="Показати повідомлення" onClick={() => onJump(m)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 bg-transparent py-2.5 pl-4 text-left">
                    <span className="grid size-9 flex-none place-items-center rounded-md bg-muted text-muted-foreground">{link ? <Link2 className="size-4" /> : <FileText className="size-4" />}</span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px]">{link ? link.replace(/^https?:\/\/(www\.)?/i, '') : m.file!.name}</span>
                      <span className="num flex items-center gap-1.5 text-xs text-muted-foreground">
                        {m.channel && <ChannelMark channel={m.channel} size={16} />}
                        {[m.file && !link && fileSize(m.file.size), m.channel ? m.direction === 'out' && 'від нас' : m.author, shortTime(m.at)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </button>
                  {link && (
                    <Button asChild variant="ghost" size="icon-sm">
                      <a href={linkHref(link)} target="_blank" rel="noreferrer" aria-label="Відкрити посилання" title="Відкрити посилання">
                        <ExternalLink />
                      </a>
                    </Button>
                  )}
                </div>
              ))
            )}
          </Fragment>
        ))}
      </div>
    </>
  )
}
