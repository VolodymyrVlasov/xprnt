import { useNavigate } from 'react-router'

import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { Button } from '@/components/ui/button'
import { useCurrentUser } from '@/features/auth/authStore'

import { SettingsTabs } from './SettingsTabs'

/** Система → Налаштування → «Інтеграції»: programs the data comes from */
export function IntegrationsPage() {
  const navigate = useNavigate()
  if (useCurrentUser().role.role !== 'admin') return <ForbiddenPage />
  return (
    <>
      <SettingsTabs value="integrations" />
      <section aria-label="BAF" className="flex flex-none items-center gap-4 rounded-lg border bg-card px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-sm font-semibold">BAF</h2>
          <span className="text-[13px] text-muted-foreground">Клієнти, номенклатура, замовлення</span>
        </div>
        <Button onClick={() => navigate('/system/settings/import-baf')}>Імпорт з BAF</Button>
      </section>
    </>
  )
}
