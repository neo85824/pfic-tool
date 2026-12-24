import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import Dashboard from './pages/Dashboard'
import ClientDetail from './pages/ClientDetail'
import PFICWorkspace from './pages/PFICWorkspace'
import UserManual from './pages/UserManual'
import ErrorBoundary from './components/ErrorBoundary'
import SlowServer from './components/SlowServer'

// The page of components is for development only: the build drops it, and its file with it.
const Gallery = import.meta.env.DEV ? lazy(() => import('./pages/Gallery')) : null

export default function App() {
  return (
    <BrowserRouter>
      <ErrorBoundary>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/clients/:clientId" element={<ClientDetail />} />
          <Route path="/holdings/:holdingId" element={<PFICWorkspace />} />
          <Route path="/manual" element={<UserManual />} />
          {Gallery && <Route path="/_components" element={<Suspense><Gallery /></Suspense>} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ErrorBoundary>
      <SlowServer />
    </BrowserRouter>
  )
}
