import { RouterProvider } from 'react-router-dom'
import { router } from '@/app/router'
import { WarmPawsStoreProvider } from '@/services/dataStore'
import { ShelterAuthProvider } from '@/services/shelterAuth'

export default function App() {
  return (
    <ShelterAuthProvider>
      <WarmPawsStoreProvider>
        <RouterProvider router={router} />
      </WarmPawsStoreProvider>
    </ShelterAuthProvider>
  )
}
