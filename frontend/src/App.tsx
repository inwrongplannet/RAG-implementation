import { lazy, Suspense, useState } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import AppShell from './components/AppShell'
import { AuthProvider } from './context/AuthContext'
import { ChatProvider } from './context/ChatContext'
import { DocumentProvider } from './context/DocumentContext'
import { hasUsedApp } from './lib/storage'
import ChatPage from './pages/ChatPage'
import DocumentsPage from './pages/DocumentsPage'
import StatusPage from './pages/StatusPage'

const LandingPage = lazy(() => import('./landing/LandingPage'))

/** First visit: the landing page. After the app has been used: straight to chat. */
function Home() {
  const [returning] = useState(hasUsedApp)
  return returning ? <Navigate to="/chat" replace /> : <LandingPage />
}

function NotFound() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
      <h1 className="text-3xl">There's no page here</h1>
      <p className="mt-3"><Link to="/chat" className="link">Go to chat</Link></p>
    </div>
  )
}

// The providers sit above every route so that opening the landing page doesn't
// lose the conversation or running uploads. They make no requests on their own.
export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ChatProvider>
          <DocumentProvider>
            <Suspense fallback={null}>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/about" element={<LandingPage />} />
                <Route element={<AppShell />}>
                  <Route path="/chat" element={<ChatPage />} />
                  <Route path="/documents" element={<DocumentsPage />} />
                  <Route path="/status" element={<StatusPage />} />
                  <Route path="/settings" element={<Navigate to="/status" replace />} />
                  <Route path="*" element={<NotFound />} />
                </Route>
              </Routes>
            </Suspense>
          </DocumentProvider>
        </ChatProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
