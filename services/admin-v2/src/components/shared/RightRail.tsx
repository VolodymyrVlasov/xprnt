import { ChevronLeft } from 'lucide-react'

import { notImplemented } from '@/lib/notImplemented'

/** Vertical «<» button at the right edge that opens the page's right panel (later stages). */
export function RightRail({ label = 'Фільтри й інструменти', onClick }: { label?: string; onClick?: () => void }) {
  return (
    <div className="absolute top-[140px] right-0 z-[3] flex flex-col gap-2">
      <button
        type="button"
        title="Відкрити панель"
        aria-expanded="false"
        onClick={onClick ?? (() => notImplemented('Права панель «Фільтри й інструменти»'))}
        className="flex w-[30px] cursor-pointer flex-col items-center gap-2 rounded-l-lg border border-r-0 bg-card py-2.5 text-xs font-medium text-foreground shadow-xs hover:bg-accent"
      >
        <ChevronLeft className="size-4" />
        <span className="rotate-180 whitespace-nowrap [writing-mode:vertical-rl]">{label}</span>
      </button>
    </div>
  )
}
