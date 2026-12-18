import { createBrowserRouter } from 'react-router-dom'
import AppLayout from '@/components/layout/AppLayout'
import LandingPage from '@/pages/LandingPage'
import CitizenHome from '@/pages/citizen/CitizenHome'
import VolunteerHome from '@/pages/volunteer/VolunteerHome'
import ProtectHome from '@/pages/protect/ProtectHome'
import AdminHome from '@/pages/admin/AdminHome'
import NotFound from '@/pages/NotFound'

// `/` renders the cinematic scroll-driven 3D storytelling landing page.
// Workspace routes (`/citizen`, `/volunteer`, `/protect`, `/admin`) share AppLayout.
export const router = createBrowserRouter([
  {
    path: '/',
    element: <LandingPage />,
  },
  {
    element: <AppLayout />,
    children: [
      { path: 'citizen', element: <CitizenHome /> },
      { path: 'volunteer', element: <VolunteerHome /> },
      { path: 'protect', element: <ProtectHome /> },
      { path: 'admin', element: <AdminHome /> },
      { path: '*', element: <NotFound /> },
    ],
  },
])
