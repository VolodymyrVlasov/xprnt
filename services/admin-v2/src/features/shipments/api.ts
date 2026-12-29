import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { create } from 'zustand'

import { api } from '@/lib/api'
import type { ReferenceItem } from '@/types'

import type { DeliverySettings, NewNpConnection, Quote, ShipmentDefaults, ShipmentInput, ShipmentLabel, ShipmentView } from './types'

const enc = encodeURIComponent
const key = (ref: string) => ['orders', 'shipment', ref] as const

export const useShipment = (ref: string | null) => useQuery({ queryKey: key(ref ?? ''), queryFn: ({ signal }) => api.get<ShipmentView>(`/orders/${enc(ref!)}/shipment`, undefined, signal), enabled: Boolean(ref) })

const reference = (name: string, city: string) => ({
  queryKey: ['references', name, { city }],
  queryFn: () => api.get<ReferenceItem[]>(`/references/${name}`, { city }),
  staleTime: Infinity,
})
export const useStreets = (city: string, enabled: boolean) => useQuery({ ...reference('np-streets', city), enabled: enabled && Boolean(city) })
/** points of a city, once: to put a recognised number into the form */
export function useFetchPoints() {
  const qc = useQueryClient()
  return async (city: string) => (city ? (await qc.fetchQuery(reference('np-warehouses', city))).map((x) => x.name) : [])
}

/** cost and day of arrival for what is filled in; null — nothing to ask for yet */
export const useQuote = (b: Pick<ShipmentInput, 'city' | 'kind' | 'seats' | 'declared' | 'date'> | null) =>
  useQuery({ queryKey: ['shipment-quote', b], queryFn: ({ signal }) => api.post<Quote>('/shipments/quote', b, signal), enabled: Boolean(b), placeholderData: keepPreviousData, staleTime: 60_000 })

export const useLabels = (orders: string[]) => useQuery({ queryKey: ['orders', 'shipment-labels', orders], queryFn: ({ signal }) => api.get<ShipmentLabel[]>('/shipments/labels', { orders: orders.join(',') }, signal) })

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
