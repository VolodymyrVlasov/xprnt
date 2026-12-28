import { Save, Undo2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { attempt } from '@/features/money/form'
import { SettingsTabs, type SettingsTab } from '@/features/system/SettingsTabs'

/** «Зберегти», «Скасувати» over a page that is edited as a whole */
export function SaveBar({ name, dirty, error, save, reset }: { name: string; dirty: boolean; error?: boolean; save: () => Promise<unknown>; reset: () => void }) {
  const [busy, setBusy] = useState(false)
  const passing = useRef(false)
  const run = async () => {
    setBusy(true)
    await attempt('Не збережено')(save(), (r) => {
      // false — the page has asked something else first
      if (r === false) return
      reset()
      toast.success('Збережено')
    })
    setBusy(false)
  }
  return (
    <div className="flex flex-none items-center gap-2">
      <Button disabled={!dirty || error || busy} aria-busy={busy || undefined} onClick={() => void run()}>
        <Save />
        Зберегти
      </Button>
      <Button variant="outline" disabled={!dirty || busy} onClick={reset}>
        <Undo2 />
        Скасувати
      </Button>
      <LeaveGuard dirty={dirty} passing={passing} name={name} />
    </div>
  )
}

export function SettingsPage({ tab, bar, ready, children }: { tab: SettingsTab; bar: React.ReactNode; ready: boolean; children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <SettingsTabs value={tab} />
      {bar}
      {ready ? children : <Skeleton className="h-64 rounded-lg" />}
    </div>
  )
}
