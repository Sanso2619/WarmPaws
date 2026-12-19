import { createBrowserRouter, Navigate } from 'react-router-dom'
import PublicLayout from '@/components/layout/PublicLayout'
import ShelterLayout from '@/components/layout/ShelterLayout'
import LandingPage from '@/pages/LandingPage'
import HowItWorksPage from '@/pages/HowItWorksPage'
import ProtectHome from '@/pages/protect/ProtectHome'
import SafetyPage from '@/pages/SafetyPage'
import CitizenHome from '@/pages/citizen/CitizenHome'
import TrackReportPage from '@/pages/TrackReportPage'
import ShelterLoginPage from '@/pages/shelter/ShelterLoginPage'
import ShelterRegisterPage from '@/pages/shelter/ShelterRegisterPage'
import ShelterDashboard from '@/pages/shelter/ShelterDashboard'
import ShelterCaseDetail from '@/pages/shelter/ShelterCaseDetail'
import ShelterResourcesPage from '@/pages/shelter/ShelterResourcesPage'
import AdminHome from '@/pages/admin/AdminHome'
import NotFound from '@/pages/NotFound'

export const router = createBrowserRouter([
  {
    path: '/',
    element: <LandingPage />,
  },
  {
    element: <PublicLayout />,
    children: [
      { path: 'how-it-works', element: <HowItWorksPage /> },
      { path: 'explore', element: <ProtectHome /> },
      { path: 'safety', element: <SafetyPage /> },
      { path: 'report', element: <CitizenHome /> },
      { path: 'track', element: <TrackReportPage /> },
      { path: 'track/:caseId', element: <TrackReportPage /> },

      // Legacy path aliases preserved so older links resolve cleanly
      { path: 'citizen', element: <Navigate to="/report" replace /> },
      { path: 'protect', element: <Navigate to="/explore" replace /> },
      { path: 'volunteer', element: <Navigate to="/shelter" replace /> },
      { path: 'admin', element: <Navigate to="/shelter/insights" replace /> },
      { path: '*', element: <NotFound /> },
    ],
  },
  {
    path: '/shelter/login',
    element: <ShelterLoginPage />,
  },
  {
    path: '/shelter/register',
    element: <ShelterRegisterPage />,
  },
  {
    path: '/shelter',
    element: <ShelterLayout />,
    children: [
      { index: true, element: <ShelterDashboard /> },
      { path: 'cases', element: <ShelterDashboard view="cases" /> },
      { path: 'cases/:caseId', element: <ShelterCaseDetail /> },
      { path: 'resources', element: <ShelterResourcesPage /> },
      { path: 'insights', element: <AdminHome /> },
    ],
  },
])
