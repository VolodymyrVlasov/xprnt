import { ExternalLink, FilePlus2, Printer } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDate, formatDateTime } from '@/lib/format'

import { useAcceptances, useOfferVersion } from './api'
import { NewContractDialog } from './dialogs'
import { ACCEPT_WAY } from './model'
import { Paper } from './parts'
import { usePaperPrint } from './usePaperPrint'

/** the text of a published version */
export function OfferVersionDialog({ version, onClose }: { version: number; onClose: () => void }) {
  const v = useOfferVersion(version).data
  const { box, print } = usePaperPrint(`Публічна оферта, версія ${version}`)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex h-[calc(100dvh-48px)] flex-col sm:max-w-[820px]" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>
            Публічна оферта: версія {version}
            {v && `, з ${formatDate(v.from)}`}
          </DialogTitle>
        </DialogHeader>
        {v ? <Paper sheet={v.sheet} box={box} /> : <Skeleton className="flex-1" />}
        <DialogFooter>
          <Button variant="outline" disabled={!v} onClick={() => print()}>
            <Printer />
            Друкувати
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** «Публічна оферта» in the card of a contact (Offer-Accepted) */
export function OfferAcceptedDialog({ contactId, name, onClose }: { contactId: string; name: string; onClose: () => void }) {
  const list = useAcceptances(contactId).data
  const last = list?.[0]
  const version = useOfferVersion(last?.version ?? null).data
  const [view, setView] = useState<'info' | 'text' | 'contract'>('info')
  if (view === 'contract') return <NewContractDialog buyerId={contactId} onClose={onClose} />
  if (view === 'text' && last) return <OfferVersionDialog version={last.version} onClose={() => setView('info')} />
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[480px]" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Публічна оферта</DialogTitle>
        </DialogHeader>
        {!list ? (
          <Skeleton className="h-36" />
        ) : (
          <dl className="m-0 grid grid-cols-[116px_minmax(0,1fr)] gap-x-3 gap-y-2.5 text-[13px] leading-5 [&>dd]:num [&>dd]:m-0 [&>dd]:font-medium [&>dt]:text-muted-foreground">
            {last ? (
              <>
                <dt>Версія</dt>
                <dd>
                  {last.version}
                  {version && `, діє з ${formatDate(version.from)}`}
                </dd>
                <dt>Прийнято</dt>
                <dd>{formatDateTime(last.at)}</dd>
                <dt>Як</dt>
                <dd>{ACCEPT_WAY[last.way]}</dd>
                <dt>Замовлення</dt>
                <dd>
                  <Link to={`/orders/${encodeURIComponent(last.orderNumber)}`} className="mono text-primary no-underline hover:underline">
                    {last.orderNumber}
                  </Link>
                </dd>
              </>
            ) : (
              <>
                <dt>Прийнято</dt>
                <dd>ще ні: оплачених замовлень немає</dd>
              </>
            )}
            <dt>Покупець</dt>
            <dd>{name}</dd>
          </dl>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setView('contract')}>
            <FilePlus2 />
            Укласти договір
          </Button>
          {last && (
            <Button onClick={() => setView('text')}>
              <ExternalLink />
              Відкрити текст
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
