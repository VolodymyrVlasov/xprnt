import { useQuery } from '@tanstack/react-query'

import { useAuthStore } from '@/features/auth/authStore'
import type { ModuleValues } from '@/features/modules/types'
import { api, API_BASE, ApiError } from '@/lib/api'

import type { Design, DesignBody, DesignFile, DesignFont, DesignSettings, FilePreflight } from './types'

export const designKeys = { settings: ['designs', 'settings'] as const, files: ['designs', 'files'] as const }

export const useDesignSettings = () => useQuery({ queryKey: designKeys.settings, queryFn: ({ signal }) => api.get<DesignSettings>('/designs/settings', undefined, signal), staleTime: Infinity })
export const saveDesignSettings = (s: DesignSettings) => api.put<DesignSettings>('/designs/settings', s)
/** reads the name, the style and the letters of the file */
export const uploadFont = (file: File) => {
  const form = new FormData()
  form.append('file', file)
  return api.post<DesignFont>('/designs/fonts', form)
}
/** the file as the customer has sent it, for the staff only; the editor shows its preview */
export async function downloadOriginal(id: string, name: string) {
  const url = URL.createObjectURL(await api.blob(`/designs/files/${id}/original`))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
export const useDesignFiles = () => useQuery({ queryKey: designKeys.files, queryFn: ({ signal }) => api.get<DesignFile[]>('/designs/files', undefined, signal) })
export const getDesign = (id: string, signal?: AbortSignal) => api.get<Design>(`/designs/${id}`, undefined, signal)

export const saveDesign = (id: string, body: DesignBody) => api.put<Design>(`/designs/${id}`, body)
export const preflightFile = (fileId: string) => api.post<FilePreflight>(`/designs/files/${fileId}/preflight`)
export const removeBackground = (fileId: string) => api.post<{ url: string }>(`/designs/files/${fileId}/remove-background`)
/** any other connected module: the picture and the parameters go in, a new picture comes back */
export const runModule = (moduleId: string, fileId: string, values: ModuleValues) => api.post<{ url: string }>(`/modules/${moduleId}/run`, { fileId, values })

/** XHR, not fetch: the dialog shows the progress of the upload */
export function uploadDesignFile(file: File, onProgress: (percent: number) => void, signal?: AbortSignal): Promise<DesignFile> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${API_BASE}/designs/files`)
    const token = useAuthStore.getState().token
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100))
    xhr.onload = () => {
      let data: (DesignFile & { detail?: string }) | null = null
      try {
        data = JSON.parse(xhr.responseText)
      } catch {
        // the answer is not JSON: the status says enough
      }
      if (xhr.status >= 200 && xhr.status < 300 && data) resolve(data)
      else reject(new ApiError(xhr.status, data?.detail ?? `Помилка сервера (${xhr.status})`, data))
    }
    xhr.onerror = () => reject(new ApiError(0, 'Немає звʼязку з сервером', null))
    xhr.onabort = () => reject(new DOMException('Aborted', 'AbortError'))
    signal?.addEventListener('abort', () => xhr.abort())
    const form = new FormData()
    form.append('file', file)
    xhr.send(form)
  })
}
