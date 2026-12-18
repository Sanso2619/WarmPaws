import { RouterProvider } from 'react-router-dom'
import { router } from '@/app/router'
import { WarmPawsStoreProvider } from '@/services/dataStore'

export default function App() {
  return (
    <WarmPawsStoreProvider>
      <RouterProvider router={router} />
    </WarmPawsStoreProvider>
  )
}
