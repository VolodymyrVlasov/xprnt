import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { DocActions } from '@/components/shared/DocActions'
import { LeaveGuard } from '@/components/shared/LeaveGuard'
import { Skeleton } from '@/components/ui/skeleton'
import { attempt } from '@/features/money/form'
import { SettingsTabs, type SettingsTab } from '@/features/system/SettingsTabs'

/** the action row over a page that is edited as a whole; closing leads to the dashboard */
export function SaveBar({ name, dirty, error, save, reset }: { name: string; dirty: boolean; error?: boolean; save: () => Promise<unknown>; reset: () => void }) {
  const [busy, setBusy] = useState(false)
  const passing = useRef(false)
  const navigate = useNavigate()
  const close = () => void navigate('/dashboard')
  const run = async (stop: boolean) => {
    setBusy(true)
    await attempt('Не збережено')(save(), (r) => {
      // false — the page has asked something else first
      if (r === false) return
      reset()
      toast.success('Збережено')
      if (stop) {
        passing.current = true
        close()
      }
    })
    setBusy(false)
  }
  return (
    <div className="flex flex-none items-center gap-2">
      <DocActions dirty={dirty} canSave={!error} busy={busy} onSave={(stop) => void run(stop)} onClose={close} />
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
