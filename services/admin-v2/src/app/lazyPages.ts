import { lazy } from 'react'

// Route-level code splitting: feature pages load on demand (AppLayout wraps <Outlet /> in <Suspense>).
export const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })))
export const OrdersPage = lazy(() => import('@/features/orders/OrdersPage').then((m) => ({ default: m.OrdersPage })))
export const OrderDetailPage = lazy(() => import('@/features/orders/OrderDetailPage').then((m) => ({ default: m.OrderDetailPage })))
export const OrderNewPage = lazy(() => import('@/features/order-new/OrderNewPage').then((m) => ({ default: m.OrderNewPage })))
export const ConstructorListPage = lazy(() => import('@/features/constructor/ConstructorListPage').then((m) => ({ default: m.ConstructorListPage })))
export const ConstructorEditPage = lazy(() => import('@/features/constructor/ConstructorEditPage').then((m) => ({ default: m.ConstructorEditPage })))
