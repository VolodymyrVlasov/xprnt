import { createBrowserRouter, Navigate } from 'react-router'

import { AppLayout } from '@/components/layout/AppLayout'
import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { PlaceholderPage } from '@/components/shared/PlaceholderPage'
import { RequireAccess, RequireAuth } from '@/features/auth/guards'
import { LoginPage } from '@/features/auth/LoginPage'
import { ConstructorEditPage, ConstructorListPage } from '@/features/constructor/ConstructorPage'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { OrderNewPage } from '@/features/order-new/OrderNewPage'
import { OrderDetailPage, OrdersPage } from '@/features/orders/OrdersPage'

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <Navigate to="/dashboard" replace /> },
          { path: '/forbidden', element: <ForbiddenPage /> },
          {
            // Every route below is checked against the role's access matrix.
            element: <RequireAccess />,
            children: [
              { path: '/dashboard', element: <DashboardPage /> },
              { path: '/orders', element: <OrdersPage /> },
              { path: '/orders/new', element: <OrderNewPage /> },
              { path: '/orders/:id', element: <OrderDetailPage /> },
              { path: '/catalog/constructor', element: <ConstructorListPage /> },
              { path: '/catalog/constructor/:id', element: <ConstructorEditPage /> },
              // Any other sidebar section → «Розділ у розробці»
              { path: '*', element: <PlaceholderPage /> },
            ],
          },
        ],
      },
    ],
  },
])
