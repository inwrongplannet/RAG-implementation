import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { onUnauthorized, setApiKey } from '../api/client'
import { loadKey, saveKey } from '../lib/storage'
import KeyDialog from '../components/KeyDialog'

interface AuthContextType {
  hasKey: boolean
  /** Goes up each time a key is entered, so failed work can be tried again. */
  keyVersion: number
  askForKey: () => void
  forgetKey: () => void
}

const AuthContext = createContext<AuthContextType | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [hasKey, setHasKey] = useState(() => {
    const saved = loadKey()
    setApiKey(saved)
    return saved !== null
  })
  const [keyVersion, setKeyVersion] = useState(0)
  const [dialog, setDialog] = useState<'closed' | 'open' | 'rejected'>('closed')

  useEffect(() => {
    onUnauthorized(() => setDialog(hasKey ? 'rejected' : 'open'))
  }, [hasKey])

  const askForKey = useCallback(() => setDialog('open'), [])

  const forgetKey = useCallback(() => {
    setApiKey(null)
    saveKey(null)
    setHasKey(false)
  }, [])

  function handleSubmit(key: string, remember: boolean) {
    setApiKey(key)
    saveKey(remember ? key : null)
    setHasKey(true)
    setDialog('closed')
    setKeyVersion((v) => v + 1)
  }

  const value = useMemo(
    () => ({ hasKey, keyVersion, askForKey, forgetKey }),
    [hasKey, keyVersion, askForKey, forgetKey],
  )

  return (
    <AuthContext.Provider value={value}>
      {children}
      {dialog !== 'closed' && (
        <KeyDialog
          rejected={dialog === 'rejected'}
          onSubmit={handleSubmit}
          onClose={() => setDialog('closed')}
        />
      )}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
