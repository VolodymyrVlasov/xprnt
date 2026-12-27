import { useQuery } from '@tanstack/react-query'

import { useAuthStore } from '@/features/auth/authStore'
import { api, API_BASE, ApiError } from '@/lib/api'

import type { Design, DesignFile, DesignSettings, DesignSides, FilePreflight } from './types'

export const designKeys = { settings: ['designs', 'settings'] as const, files: ['designs', 'files'] as const }

export const useDesignSettings = () => useQuery({ queryKey: designKeys.settings, queryFn: ({ signal }) => api.get<DesignSettings>('/designs/settings', undefined, signal), staleTime: Infinity })
export const useDesignFiles = () => useQuery({ queryKey: designKeys.files, queryFn: ({ signal }) => api.get<DesignFile[]>('/designs/files', undefined, signal) })
export const getDesign = (id: string, signal?: AbortSignal) => api.get<Design>(`/designs/${id}`, undefined, signal)

export const saveDesign = (id: string, sides: DesignSides) => api.put<Design>(`/designs/${id}`, { sides })
export const preflightFile = (fileId: string) => api.post<FilePreflight>(`/designs/files/${fileId}/preflight`)
export const removeBackground = (fileId: string) => api.post<{ url: string }>(`/designs/files/${fileId}/remove-background`)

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
