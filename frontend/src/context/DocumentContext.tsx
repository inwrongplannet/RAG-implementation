import {
  createContext, useCallback, useContext, useEffect, useMemo, useReducer, useState, type ReactNode,
} from 'react'
import {
  ApiError, deleteDocument, describeError, getDocumentStatus, isAuthError, listDocuments,
  uploadDocument, type DocumentListItem,
} from '../api/client'
import { newId } from '../lib/id'
import { useAuth } from './AuthContext'

export interface Upload {
  id: string
  file: File
  jobId: string | null
  status: 'waiting' | 'sending' | 'queued' | 'processing' | 'done' | 'failed'
  error: string | null
  /** False when sending the same file again could not help. */
  canRetry: boolean
  /** Refused for want of a key, so it goes out again once one is entered. */
  needsKey: boolean
}

type Action =
  | { type: 'ADD'; uploads: Upload[] }
  | { type: 'PATCH'; id: string; patch: Partial<Upload> }
  | { type: 'CLEAR_FINISHED' }
  | { type: 'RESEND_REFUSED' }

function reducer(uploads: Upload[], action: Action): Upload[] {
  switch (action.type) {
    case 'ADD':
      return [...uploads, ...action.uploads]
    case 'PATCH':
      return uploads.map((u) => (u.id === action.id ? { ...u, ...action.patch } : u))
    case 'CLEAR_FINISHED':
      return uploads.filter((u) => u.status !== 'done' && u.status !== 'failed')
    case 'RESEND_REFUSED':
      return uploads.map((u) => (u.needsKey ? { ...u, status: 'waiting', error: null, needsKey: false } : u))
  }
}

// The server allows 10 requests a minute per route by default, so job status is
// checked for one upload at a time, slowly. Being told to slow down says nothing
// about the job itself and must never mark it as failed.
const FIRST_POLL_MS = 2_000
const POLL_MS = 7_000
const BACKOFF_MS = 15_000
const MAX_SEND_ATTEMPTS = 6

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const isRateLimit = (err: unknown) => err instanceof ApiError && err.status === 429

interface DocumentContextType {
  /** null until the list has loaded once. */
  documents: DocumentListItem[] | null
  loading: boolean
  error: string | null
  needsKey: boolean
  uploads: Upload[]
  refresh: () => Promise<void>
  addFiles: (files: File[]) => void
  retryUpload: (id: string) => void
  clearFinished: () => void
  /** Resolves to an error message, or null once deleted. */
  remove: (id: string) => Promise<string | null>
}

const DocumentContext = createContext<DocumentContextType | null>(null)

export function DocumentProvider({ children }: { children: ReactNode }) {
  const { keyVersion } = useAuth()
  const [documents, setDocuments] = useState<DocumentListItem[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [needsKey, setNeedsKey] = useState(false)
  const [uploads, dispatch] = useReducer(reducer, [])

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      setDocuments((await listDocuments()).documents)
      setError(null)
      setNeedsKey(false)
    } catch (err) {
      setError(describeError(err))
      setNeedsKey(isAuthError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  const send = useCallback(
    async ({ id, file }: Upload) => {
      const patch = (p: Partial<Upload>) => dispatch({ type: 'PATCH', id, patch: p })
      patch({ status: 'sending', error: null })
      for (let attempt = 1; ; attempt++) {
        try {
          const res = await uploadDocument(file)
          patch({ status: res.status, jobId: res.job_id, error: null })
          if (res.status === 'done') await refresh()
          return
        } catch (err) {
          if (isRateLimit(err) && attempt < MAX_SEND_ATTEMPTS) {
            patch({ error: 'The server is limiting uploads. Trying again shortly.' })
            await sleep(BACKOFF_MS)
            continue
          }
          patch({ status: 'failed', error: describeError(err), needsKey: isAuthError(err) })
          return
        }
      }
    },
    [refresh],
  )

  useEffect(() => dispatch({ type: 'RESEND_REFUSED' }), [keyVersion])

  // Send one file at a time.
  const next = uploads.some((u) => u.status === 'sending')
    ? undefined
    : uploads.find((u) => u.status === 'waiting')
  useEffect(() => {
    if (next) void send(next)
  }, [next, send])

  const pendingJobs = uploads
    .filter((u) => u.status === 'queued' || u.status === 'processing')
    .map((u) => `${u.id} ${u.jobId}`)
    .join('\n')
  useEffect(() => {
    if (!pendingJobs) return
    const jobs = pendingJobs.split('\n').map((line) => line.split(' '))
    let timer: ReturnType<typeof setTimeout>
    let cancelled = false
    let turn = 0

    async function poll() {
      const [id, jobId] = jobs[turn++ % jobs.length]
      let delay = POLL_MS
      try {
        const res = await getDocumentStatus(jobId)
        if (cancelled) return
        dispatch({ type: 'PATCH', id, patch: { status: res.status, error: res.error } })
        if (res.status === 'done') await refresh()
      } catch (err) {
        if (cancelled) return
        // Resumes when a new key is entered.
        if (isAuthError(err)) return
        if (err instanceof ApiError && err.status === 404) {
          dispatch({
            type: 'PATCH',
            id,
            patch: {
              status: 'failed',
              error: 'The server lost track of this job. Check the list below before uploading again.',
            },
          })
        }
        delay = BACKOFF_MS
      }
      if (!cancelled) timer = setTimeout(poll, delay)
    }

    timer = setTimeout(poll, FIRST_POLL_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [pendingJobs, keyVersion, refresh])

  const addFiles = useCallback((files: File[]) => {
    dispatch({
      type: 'ADD',
      uploads: files.map((file) => {
        const isPdf = file.name.toLowerCase().endsWith('.pdf')
        return {
          id: newId(),
          file,
          jobId: null,
          status: isPdf ? 'waiting' : 'failed',
          error: isPdf ? null : 'Not a PDF. Only PDF files can be indexed.',
          canRetry: isPdf,
          needsKey: false,
        }
      }),
    })
  }, [])

  const retryUpload = useCallback((id: string) => {
    dispatch({ type: 'PATCH', id, patch: { status: 'waiting', error: null, jobId: null, needsKey: false } })
  }, [])

  const clearFinished = useCallback(() => dispatch({ type: 'CLEAR_FINISHED' }), [])

  const remove = useCallback(async (id: string) => {
    try {
      await deleteDocument(id)
      setDocuments((docs) => docs?.filter((d) => d.id !== id) ?? null)
      return null
    } catch (err) {
      return describeError(err)
    }
  }, [])

  const value = useMemo(
    () => ({
      documents, loading, error, needsKey, uploads, refresh, addFiles, retryUpload, clearFinished, remove,
    }),
    [documents, loading, error, needsKey, uploads, refresh, addFiles, retryUpload, clearFinished, remove],
  )
  return <DocumentContext.Provider value={value}>{children}</DocumentContext.Provider>
}

export function useDocuments(): DocumentContextType {
  const ctx = useContext(DocumentContext)
  if (!ctx) throw new Error('useDocuments must be used within DocumentProvider')
  return ctx
}
