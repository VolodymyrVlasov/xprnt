import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { useBafJob } from './job'

export const BAF_PAGE = '/system/settings/import-baf'

/** an import that ends while the person is in another section says so */
export function BafJobToasts() {
  const job = useBafJob((s) => s.job)
  const away = useLocation().pathname !== BAF_PAGE
  const navigate = useNavigate()
  const running = useRef<string | null>(null)
  useEffect(() => {
    if (job?.state === 'running') return void (running.current = job.write ? job.id : null)
    if (!job || running.current !== job.id) return
    running.current = null
    if (!away) return
    const action = { label: 'Відкрити', onClick: () => navigate(BAF_PAGE) }
    if (job.state === 'done') toast.success('Імпорт з BAF завершено', { duration: Infinity, action })
    else toast.error('Імпорт з BAF не виконано', { description: job.error, duration: Infinity, action })
  }, [job, away, navigate])
  return null
}
