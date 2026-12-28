import { Navigate, useLocation } from 'react-router'

/** the cashier screen was a section of its own (/pos): its links keep the opened order */
export const CashRedirect = () => <Navigate to={{ pathname: '/cash', search: useLocation().search }} replace />
