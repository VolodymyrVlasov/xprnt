import { createBrowserRouter, Navigate } from 'react-router'

import { AppLayout } from '@/components/layout/AppLayout'
import { ForbiddenPage } from '@/components/shared/ForbiddenPage'
import { PlaceholderPage } from '@/components/shared/PlaceholderPage'
import { RequireAccess, RequireAuth } from '@/features/auth/guards'
import { LoginPage } from '@/features/auth/LoginPage'

import {
  BankPage,
  BranchCardPage,
  BranchesPage,
  CashPage,
  ChatSettingsPage,
  ChatsPage,
  ClientScreen,
  ClientsPage,
  CompaniesPage,
  CompanyCardPage,
  ConstructorEditPage,
  ConstructorListPage,
  DashboardPage,
  DeliverySettingsPage,
  DesignerSettingsPage,
  DictionariesPage,
  DiscountsPage,
  EmployeeCardPage,
  EmployeesPage,
  EquipmentCardPage,
  EquipmentPage,
  GarmentEditPage,
  GarmentImportPage,
  GarmentListPage,
  ImpositionPage,
  MergedDocPage,
  MergedPage,
  MessagesPage,
  ModulesPage,
  NomenclatureItemPage,
  NomenclaturePage,
  OperationPage,
  OrderDetailPage,
  OrderHistoryPage,
  OrderNewPage,
  OrderRelatedPage,
  OrdersPage,
  PaymentSettingsPage,
  PermissionsPage,
  PosPage,
  PreflightPage,
  PricePage,
  PrintSettingsPage,
  ProductCalcPage,
  ProductsPage,
  ProfilePage,
  PurgePage,
  RatesPage,
  ReceiptPage,
  ReportCategories,
  ReportChannels,
  ReportFinance,
  ReportRevenue,
  SchedulePage,
  ShiftsPage,
} from './lazyPages'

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
              // :id is the order number (W-2481), resolved by the API
              { path: '/orders/:id', element: <OrderDetailPage /> },
              { path: '/orders/:id/history', element: <OrderHistoryPage /> },
              { path: '/orders/:id/documents', element: <OrderRelatedPage /> },
              { path: '/preflight/:id', element: <PreflightPage /> },
              { path: '/imposition/:id', element: <ImpositionPage /> },
              { path: '/catalog/constructor', element: <ConstructorListPage /> },
              { path: '/catalog/constructor/garments', element: <GarmentListPage /> },
              { path: '/catalog/constructor/garments/import', element: <GarmentImportPage /> },
              // :id is the template id or «new» (?from= copies another one)
              { path: '/catalog/constructor/garments/:id', element: <GarmentEditPage /> },
              { path: '/catalog/constructor/:id', element: <ConstructorEditPage /> },
              { path: '/catalog/nomenclature', element: <NomenclaturePage /> },
              // :id is the item id (DB autoincrement) or «new» (?groupId=)
              { path: '/catalog/nomenclature/:id', element: <NomenclatureItemPage /> },
              // Any other sidebar section → «Розділ у розробці»
              { path: '/chats', element: <ChatsPage /> },
              // the section before it became «Чати»
              { path: '/notifications', element: <Navigate to="/chats" replace /> },
              { path: '/admin/purge', element: <PurgePage /> },
              { path: '/catalog/products', element: <ProductsPage /> },
              // :id is the product of the constructor; ?line= opens a line of the cart
              { path: '/catalog/products/:id', element: <ProductCalcPage /> },
              { path: '/catalog/products/:sku/price', element: <PricePage /> },
              { path: '/system/settings', element: <PermissionsPage /> },
              { path: '/system/settings/designer', element: <DesignerSettingsPage /> },
              { path: '/system/settings/modules', element: <ModulesPage /> },
              { path: '/system/settings/delivery', element: <DeliverySettingsPage /> },
              { path: '/system/settings/payments', element: <PaymentSettingsPage /> },
              { path: '/system/settings/print', element: <PrintSettingsPage /> },
              { path: '/system/settings/messages', element: <MessagesPage /> },
              { path: '/system/settings/discounts', element: <DiscountsPage /> },
              { path: '/system/settings/rates', element: <RatesPage /> },
              { path: '/system/settings/dictionaries', element: <DictionariesPage /> },
              { path: '/profile', element: <ProfilePage /> },
              // ?order= is the number of the opened order
              { path: '/pos', element: <PosPage /> },
              { path: '/cash', element: <CashPage /> },
              { path: '/cash/shifts', element: <ShiftsPage /> },
              { path: '/cash/:id', element: <ReceiptPage /> },
              { path: '/bank', element: <BankPage /> },
              { path: '/bank/:id', element: <OperationPage /> },
              { path: '/system/settings/chats', element: <ChatSettingsPage /> },
              { path: '/analytics/finance', element: <ReportFinance /> },
              { path: '/analytics/revenue', element: <ReportRevenue /> },
              { path: '/analytics/categories', element: <ReportCategories /> },
              { path: '/analytics/channels', element: <ReportChannels /> },
              { path: '/production/schedule', element: <SchedulePage /> },
              { path: '/system/companies', element: <CompaniesPage /> },
              // :id is the id of the company / branch or «new»
              { path: '/system/companies/:id', element: <CompanyCardPage /> },
              { path: '/system/branches', element: <BranchesPage /> },
              { path: '/system/branches/:id', element: <BranchCardPage /> },
              { path: '/system/employees', element: <EmployeesPage /> },
              // :id is the employee id or «new»
              { path: '/system/employees/:id', element: <EmployeeCardPage /> },
              { path: '/workshop/equipment', element: <EquipmentPage /> },
              // :id is the machine id or «new» (?folderId=)
              { path: '/workshop/equipment/:id', element: <EquipmentCardPage /> },
              { path: '/super-orders', element: <MergedPage /> },
              { path: '/super-orders/:id', element: <MergedDocPage /> },
              { path: '/clients', element: <ClientsPage /> },
              { path: '/clients/new', element: <ClientScreen /> },
              { path: '/clients/contacts/:id', element: <ClientScreen /> },
              { path: '/clients/companies/:id', element: <ClientScreen /> },
              // old menu routes (SPEC: /clients…, /admin/purge)
              { path: '/catalog/clients/*', element: <Navigate to="/clients" replace /> },
              { path: '/system/purge', element: <Navigate to="/admin/purge" replace /> },
              { path: '*', element: <PlaceholderPage /> },
            ],
          },
        ],
      },
    ],
  },
])
