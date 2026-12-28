import { Check, MessageCircle } from 'lucide-react'

import { cn } from '@/lib/utils'

import { REQ_CHANNELS } from './helpers'
import { MegaTop } from './MegaMenu'
import { IcoTile } from './parts'
import { CHANNEL_REQ_LABEL, type ReqChannel } from './types'

/** «Канал звернення»: short list of tiles, no search; empty by default. */
export function ChannelMega({ value, onChange, editable }: { value: ReqChannel | null; onChange: (c: ReqChannel) => void; editable: boolean }) {
  return (
    <>
      <MegaTop
        left={
          <>
            <IcoTile tone="primary">
              <MessageCircle />
            </IcoTile>
            <span className="text-base leading-6 font-semibold">Канал звернення</span>
          </>
        }
      />
      <div role="radiogroup" aria-label="Канал звернення" className="grid grid-cols-5 phone:grid-cols-2 gap-2.5">
        {REQ_CHANNELS.map((c) => {
          const on = value === c.id
          const Icon = c.icon
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={!editable}
              onClick={() => onChange(c.id)}
              className={cn('relative flex cursor-pointer flex-col items-center gap-2 rounded-md border bg-background px-2 py-3', on && 'border-primary text-primary shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_15%,transparent)]')}
            >
              <IcoTile tone={on ? 'primary' : 'muted'}>
                <Icon />
              </IcoTile>
              <span className="text-sm">{CHANNEL_REQ_LABEL[c.id]}</span>
              {on && <Check className="absolute top-2 right-2 size-4" />}
            </button>
          )
        })}
      </div>
    </>
  )
}
