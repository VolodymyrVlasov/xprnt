import { ExternalLink, LoaderCircle, SendHorizontal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Avatar } from '@/components/order/requisites/parts'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { uploadOrderFile } from '@/features/calculator/api'
import { AttachButton, FileTile, PickedFile } from '@/features/chats/parts'
import type { ChatFile } from '@/features/chats/types'
import { REAL_ORDERS } from '@/lib/env'
import { formatDateTime } from '@/lib/format'
import { notImplemented } from '@/lib/notImplemented'
import { cn } from '@/lib/utils'
import type { OrderComment } from '@/types/orderDoc'

/**
 * «Коментарі» tab of the order pages (Order-Detail-Chat): a messenger feed — people with avatar, name,
 * role and time (own on the right), system entries centred in grey; Enter sends, Shift+Enter — new line.
 */
export function CommentsSheet({
  open,
  onOpenChange,
  number,
  comments,
  me,
  onSend,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  number: string
  comments: OrderComment[]
  me: string
  onSend: (text: string, file?: ChatFile) => Promise<unknown>
}) {
  const [text, setText] = useState('')
  const [file, setFile] = useState<ChatFile | null>(null)
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'end' }))
  }, [open, comments.length])

  const can = Boolean(text.trim()) || file !== null
  const send = async () => {
    if (!can || busy) return
    setBusy(true)
    try {
      await onSend(text, file ?? undefined)
      setText('')
      setFile(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-[400px] flex-col gap-0 p-0 sm:max-w-[400px]">
        <SheetHeader className="flex-row items-center justify-between gap-2 border-b px-5 py-3.5">
          <div className="flex min-w-0 flex-col">
            <SheetDescription className="text-xs">
              Замовлення {number} · {new Set(comments.filter((c) => !c.system).map((c) => c.author)).size} учасники
            </SheetDescription>
            <SheetTitle className="text-[15px] leading-5">Коментарі</SheetTitle>
          </div>
          <Button variant="ghost" size="icon-sm" className="mr-8" aria-label="Відкріпити у плаваюче вікно" title="Відкріпити" onClick={() => notImplemented('Плаваюче вікно коментарів')}>
            <ExternalLink />
          </Button>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-5 py-4">
          {comments.length === 0 && <span className="m-auto text-[13px] text-muted-foreground">Коментарів ще немає</span>}
          {comments.map((c) =>
            c.system ? (
              <div key={c.id} className="mx-auto max-w-[92%] text-center text-xs leading-4 text-muted-foreground">
                <span className="num">{formatDateTime(c.created_at)}</span> · {c.text} · {c.author}
              </div>
            ) : (
              <div key={c.id} className={cn('flex max-w-[88%] gap-2', c.author === me && 'self-end')}>
                {c.author !== me && <Avatar name={c.author} />}
                <div className="flex min-w-0 flex-col gap-1">
                  <span className={cn('text-xs leading-4 text-muted-foreground', c.author === me && 'text-right')}>
                    <b className="font-medium text-foreground">{c.author}</b>
                    {c.role && ` · ${c.role}`} · <span className="num">{formatDateTime(c.created_at)}</span>
                  </span>
                  {c.text && <span className={cn('rounded-lg px-3 py-2 text-[13px] leading-[18px] whitespace-pre-wrap', c.author === me ? 'bg-primary text-primary-foreground' : 'bg-muted')}>
                    {c.text.split(/(@[А-ЯІЇЄҐA-Z][\p{L}’'-]+(?: [А-ЯІЇЄҐA-Z][\p{L}’'-]+)?)/u).map((part, i) =>
                      part.startsWith('@') ? (
                        <b key={i} className="font-semibold">
                          {part}
                        </b>
                      ) : (
                        part
                      ),
                    )}
                  </span>}
                  {c.file && (
                    <span className={cn('max-w-full', c.author === me ? 'self-end' : 'self-start')}>
                      <FileTile file={c.file} />
                    </span>
                  )}
                </div>
              </div>
            ),
          )}
          <div ref={end} />
        </div>
        {file && (
          <div className="flex border-t px-3 pt-3">
            <PickedFile file={file} onRemove={() => setFile(null)} />
          </div>
        )}
        <div className={cn('flex items-end gap-2 p-3', !file && 'border-t')}>
          <AttachButton onPick={setFile} upload={REAL_ORDERS ? uploadOrderFile : undefined} />
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send()
              }
            }}
            rows={1}
            placeholder="Коментар… @ — згадати колегу"
            aria-label="Новий коментар"
            className="max-h-32 min-h-10 flex-1 resize-none rounded-md border border-input-soft bg-background px-3.5 py-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
          <Button size="icon" aria-label="Надіслати" disabled={!can || busy} onClick={() => void send()}>
            {busy ? <LoaderCircle className="animate-spin" /> : <SendHorizontal />}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
