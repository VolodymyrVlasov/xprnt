import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'

import { api } from '@/lib/api'
import type { ReferenceItem } from '@/types'

import { merge, recognize } from './model'
import type { DeliverySettings, NewNpConnection, PointKind, Quote, ShipmentDefaults, ShipmentInput, ShipmentLabel, ShipmentView } from './types'

const enc = encodeURIComponent
const key = (ref: string) => ['orders', 'shipment', ref] as const

export const useShipment = (ref: string | null) => useQuery({ queryKey: key(ref ?? ''), queryFn: ({ signal }) => api.get<ShipmentView>(`/orders/${enc(ref!)}/shipment`, undefined, signal), enabled: Boolean(ref) })

/** which list of the directory of Nova Poshta */
export type Directory = { name: 'np-cities' } | { name: 'np-warehouses'; city: string; kind?: PointKind } | { name: 'np-streets'; city: string }

const directory = ({ name, ...where }: Directory, q: Record<string, string>) => ({
  queryKey: ['references', name, where, q],
  queryFn: async ({ signal }: { signal: AbortSignal }) => (await api.get<ReferenceItem[]>(`/references/${name}`, { ...where, ...q }, signal)).map((x) => x.name),
  staleTime: 3_600_000,
})
export const useDirectory = (from: Directory, q: string, enabled: boolean) => useQuery({ ...directory(from, { q }), enabled, placeholderData: keepPreviousData })

/** a pasted text → the form; the places are looked up in the directory */
export function useRecognize() {
  const qc = useQueryClient()
  return async (f: ShipmentInput, text: string) => {
    const r = recognize(text, await qc.fetchQuery(directory({ name: 'np-cities' }, { text: text.slice(0, 3000) })))
    const city = r.city ?? f.city
    const points = r.point && city ? await qc.fetchQuery(directory({ name: 'np-warehouses', city, kind: r.kind }, { q: r.point.slice(1) })) : []
    return merge(f, r, points)
  }
}

/** cost and day of arrival for what is filled in; null — nothing to ask for yet */
export const useQuote = (b: Pick<ShipmentInput, 'city' | 'kind' | 'seats' | 'declared' | 'date'> | null) =>
  useQuery({ queryKey: ['shipment-quote', b], queryFn: ({ signal }) => api.post<Quote>('/shipments/quote', b, signal), enabled: Boolean(b), placeholderData: keepPreviousData, staleTime: 60_000 })

export const useLabels = (orders: string[]) => useQuery({ queryKey: ['orders', 'shipment-labels', orders], queryFn: ({ signal }) => api.get<ShipmentLabel[]>('/shipments/labels', { orders: orders.join(',') }, signal) })

/** the PDF of Nova Poshta that goes on the parcels */
export const useMarking = (orders: string[], copies: number | null) =>
  useQuery({ queryKey: ['shipment-marking', orders, copies], queryFn: ({ signal }) => api.blob('/shipments/marking', { orders: orders.join(','), copies }, signal), enabled: copies !== null, retry: false, gcTime: 0, staleTime: Infinity })

export function useShipmentWrites(ref: string) {
  const qc = useQueryClient()
  const apply = async (p: Promise<ShipmentView>) => {
    const v = await p
    qc.setQueryData(key(ref), v)
    void qc.invalidateQueries({ queryKey: ['orders'] })
    return v
  }
  const path = `/orders/${enc(ref)}/shipment`
  return {
    create: (b: ShipmentInput) => apply(api.post<ShipmentView>(path, b)),
    update: (b: ShipmentInput) => apply(api.put<ShipmentView>(path, b)),
    remove: () => apply(api.delete<ShipmentView>(path)),
    /** the ТТН was made outside the program: only its number */
    setNumber: (ttn: string) => apply(api.put<ShipmentView>(`${path}/number`, { ttn })),
  }
}

export const useDeliverySettings = () => useQuery({ queryKey: ['delivery-settings'], queryFn: ({ signal }) => api.get<DeliverySettings>('/delivery-settings', undefined, signal) })
export function useDeliverySettingsWrites() {
  const qc = useQueryClient()
  const apply = async (p: Promise<DeliverySettings>) => {
    qc.setQueryData(['delivery-settings'], await p)
    // drafts are filled from the settings
    void qc.invalidateQueries({ queryKey: ['orders', 'shipment'] })
    void qc.invalidateQueries({ queryKey: ['modules'] })
  }
  return {
    save: (b: ShipmentDefaults) => apply(api.put<DeliverySettings>('/delivery-settings', b)),
    connect: (companyId: string, b: NewNpConnection) => apply(api.put<DeliverySettings>(`/delivery-settings/${enc(companyId)}`, b)),
    disconnect: (companyId: string) => apply(api.delete<DeliverySettings>(`/delivery-settings/${enc(companyId)}`)),
    check: (companyId: string, b: NewNpConnection) => api.post<{ ok: boolean; text: string }>(`/delivery-settings/${enc(companyId)}/check`, b),
  }
}

/** dialogs of a ТТН: opened from the journal (F9, print) and from the order document */
export type ShipmentDialog = { type: 'form'; order: string; draft?: ShipmentInput } | { type: 'delete'; order: string } | { type: 'labels'; orders: string[] }
export const useShipmentDialog = create<{ target: ShipmentDialog | null; open: (t: ShipmentDialog) => void; close: () => void }>()((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}))
