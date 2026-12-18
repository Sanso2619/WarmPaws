import { createBrowserRouter, Navigate } from 'react-router-dom'
import AppLayout from '@/components/layout/AppLayout'
import CitizenHome from '@/pages/citizen/CitizenHome'
import VolunteerHome from '@/pages/volunteer/VolunteerHome'
import AdminHome from '@/pages/admin/AdminHome'
import NotFound from '@/pages/NotFound'

// Demo roles are route prefixes. There is no authentication yet; the role
// switcher in the layout simply navigates between these sections.
export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppLayout />,
    children: [
      { index: true, element: <Navigate to="/citizen" replace /> },
      { path: 'citizen', element: <CitizenHome /> },
      { path: 'volunteer', element: <VolunteerHome /> },
      { path: 'admin', element: <AdminHome /> },
      { path: '*', element: <NotFound /> },
    ],
  },
])
