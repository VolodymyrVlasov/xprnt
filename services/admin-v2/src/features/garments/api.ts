import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

import type { GarmentImport, GarmentInput, GarmentTemplate } from './types'

export const garmentKeys = { all: ['garment-templates'] as const }

/** a few templates per shop: one list for the journal, the editor of a template and the design editor */
export const useGarmentTemplates = () => useQuery({ queryKey: garmentKeys.all, queryFn: ({ signal }) => api.get<GarmentTemplate[]>('/garment-templates', undefined, signal), staleTime: 60_000 })

export const createGarment = (t: GarmentInput) => api.post<GarmentTemplate>('/garment-templates', t)
export const saveGarment = (id: string, t: GarmentInput) => api.put<GarmentTemplate>(`/garment-templates/${id}`, t)
/** the photo without its background, as preparePhoto has cut it */
export const uploadGarmentPhoto = async (blob: Blob, name: string) => {
  const form = new FormData()
  form.append('file', blob, name)
  return (await api.post<{ url: string }>('/garment-templates/photos', form)).url
}
/** all of them or none */
export const importGarments = (body: GarmentImport) => api.post<GarmentTemplate[]>('/garment-templates/import', body)
export const deleteGarment = (id: string) => api.delete<void>(`/garment-templates/${id}`)
