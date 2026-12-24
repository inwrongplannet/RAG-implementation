import { lazy, Suspense, useEffect, useState } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import AppShell from './components/AppShell'
import { AuthProvider } from './context/AuthContext'
import { ChatProvider } from './context/ChatContext'
import { DocumentProvider } from './context/DocumentContext'
import { hasUsedApp } from './lib/storage'
import { useTitle } from './lib/useTitle'
import ChatPage from './pages/ChatPage'
import DocumentsPage from './pages/DocumentsPage'
import StatusPage from './pages/StatusPage'

const LandingPage = lazy(() => import('./landing/LandingPage'))

/** First visit: the landing page. After the app has been used: straight to chat.
 *  Both are redirects, so that Back from the chat finds the landing page again. */
function Home() {
  const [returning] = useState(hasUsedApp)
  return <Navigate to={returning ? '/chat' : '/about'} replace />
}

function NotFound() {
  useTitle('Page not found')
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
  useEffect(() => {
    // A file dropped beside the drop zone would otherwise open in place of the
    // app, and the conversation, key and uploads would be gone.
    function refuseFiles(e: DragEvent) {
      if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'none'
    }
    window.addEventListener('dragover', refuseFiles)
    window.addEventListener('drop', refuseFiles)
    return () => {
      window.removeEventListener('dragover', refuseFiles)
      window.removeEventListener('drop', refuseFiles)
    }
  }, [])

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
