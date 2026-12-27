import { toast } from 'sonner'

import { ApiError } from '@/lib/api'

/** rejection handler of a write: toast with the reason from the server */
export const showError = (title: string) => (e: unknown) => {
  toast.error(title, { description: e instanceof ApiError ? e.detail : undefined })
}
