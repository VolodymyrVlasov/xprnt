import { lazy } from 'react'

// Route-level code splitting: feature pages load on demand (AppLayout wraps <Outlet /> in <Suspense>).
export const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })))
export const OrdersPage = lazy(() => import('@/features/orders/OrdersPage').then((m) => ({ default: m.OrdersPage })))
export const OrderDetailPage = lazy(() => import('@/features/order-doc/OrderDocPage').then((m) => ({ default: m.OrderDocPage })))
export const OrderNewPage = lazy(() => import('@/features/order-new/OrderNewPage').then((m) => ({ default: m.OrderNewPage })))
export const ConstructorListPage = lazy(() => import('@/features/constructor/ConstructorListPage').then((m) => ({ default: m.ConstructorListPage })))
export const ConstructorEditPage = lazy(() => import('@/features/constructor/ConstructorEditPage').then((m) => ({ default: m.ConstructorEditPage })))
export const OrderHistoryPage = lazy(() => import('@/features/order-doc/HistoryPage').then((m) => ({ default: m.HistoryPage })))
export const OrderRelatedPage = lazy(() => import('@/features/order-doc/RelatedPage').then((m) => ({ default: m.RelatedPage })))
export const PreflightPage = lazy(() => import('@/features/order-doc/ReportPages').then((m) => ({ default: m.PreflightPage })))
export const ImpositionPage = lazy(() => import('@/features/order-doc/ReportPages').then((m) => ({ default: m.ImpositionPage })))
export const ClientsPage = lazy(() => import('@/features/clients/ClientsPage').then((m) => ({ default: m.ClientsPage })))
export const ClientScreen = lazy(() => import('@/features/clients/ClientScreen').then((m) => ({ default: m.ClientScreen })))
export const NotificationsPage = lazy(() => import('@/features/notifications/NotificationsPage').then((m) => ({ default: m.NotificationsPage })))
