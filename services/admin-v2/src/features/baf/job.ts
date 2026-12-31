/**
 * The preview or the import that goes on in the background. It lives beside the page: the person may go to another
 * section and come back, and after a reload the server is asked what is still going on.
 */
import { create } from 'zustand'

import { useAuthStore } from '@/features/auth/authStore'
import { api, ApiError } from '@/lib/api'
import { queryClient } from '@/lib/queryClient'

import { refreshAfterImport } from './api'
import type { BafJob, ImportBody } from './types'

/** what only the wizard knows about the rows: needed for the preview dialog and the report */
export interface Sent {
  body: ImportBody
  /** rows of the lists the person has not ticked */
  off: { clients: number; items: number; orders: number }
  /** and why, for the file of skipped rows */
  skipped: string[][]
}
interface State {
  job: BafJob | null
  sent: Sent | null
  /** whose job it is */
  owner: string | null
}

export const useBafJob = create<State>(() => ({ job: null, sent: null, owner: null }))
const me = () => useAuthStore.getState().user?.id ?? null
const url = (id: string) => `/baf/jobs/${encodeURIComponent(id)}`
export const POLL_MS = 700
/** polls that may fail in a row before the person is told */
const PATIENCE = 20
export const LOST = 'Звʼязок із завданням втрачено. Перевірте «Минулі імпорти»: якщо його там немає, повторіть'

let watched: string | null = null
async function watch(id: string) {
  if (watched === id) return
  watched = id
  let failures = 0
  while (useBafJob.getState().job?.id === id && useBafJob.getState().job?.state === 'running') {
    await new Promise((r) => setTimeout(r, POLL_MS))
    const { job: now, owner } = useBafJob.getState()
    // signed out or another person
    if (now?.id !== id || owner !== me()) break
    try {
      const job = await api.get<BafJob>(url(id))
      failures = 0
      if (useBafJob.getState().job?.id !== id) break
      // the sections are read anew before the report offers to open them
      if (job.write && job.state === 'done') await refreshAfterImport(queryClient)
      useBafJob.setState({ job })
    } catch (e) {
      // a short loss of the connection is waited out
      if (e instanceof ApiError && e.status !== 404 && ++failures < PATIENCE) continue
      useBafJob.setState({ job: { ...now, state: 'failed', error: LOST } })
    }
  }
  if (watched === id) watched = null
}

export async function startBafJob(write: boolean, sent: Sent) {
  const job = await api.post<BafJob>('/baf/jobs', { write, body: sent.body })
  useBafJob.setState({ job, sent, owner: me() })
  void watch(job.id)
}

/** the page was opened: what is going on, or has ended unseen */
export async function resumeBafJob() {
  const s = useBafJob.getState()
  if (s.owner !== me()) useBafJob.setState({ job: null, sent: null, owner: me() })
  else if (s.job) return void watch(s.job.id)
  const job = await api.get<BafJob | null>('/baf/jobs/current').catch(() => null)
  // a preview without its rows cannot be continued
  if (!job || useBafJob.getState().job || (!job.write && job.state !== 'running')) return
  useBafJob.setState({ job })
  void watch(job.id)
}

/** the result was seen */
export function dismissBafJob() {
  const { job } = useBafJob.getState()
  useBafJob.setState({ job: null, sent: null })
  if (job && job.state !== 'running') void api.delete(url(job.id)).catch(() => undefined)
}
