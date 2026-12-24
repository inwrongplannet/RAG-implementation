import { useEffect, useState } from 'react'
import type { DocumentListItem } from '../api/client'
import Dropzone from '../components/Dropzone'
import Notice from '../components/Notice'
import { useAuth } from '../context/AuthContext'
import { useDocuments, type Upload } from '../context/DocumentContext'
import { useTitle } from '../lib/useTitle'

const STATUS_LABEL: Record<Upload['status'], string> = {
  waiting: 'Waiting',
  sending: 'Uploading and indexing',
  queued: 'Waiting for a worker',
  processing: 'Indexing',
  done: 'Indexed',
  failed: 'Failed',
}

export default function DocumentsPage() {
  useTitle('Documents')
  const { keyVersion, askForKey } = useAuth()
  const {
    documents, loading, error, needsKey, uploads, refresh, addFiles, retryUpload, clearFinished, remove,
  } = useDocuments()

  // Also runs again when a key is entered, which is often what was missing.
  useEffect(() => {
    void refresh()
  }, [refresh, keyVersion])

  const anyFinished = uploads.some((u) => u.status === 'done' || u.status === 'failed')

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="text-3xl">Documents</h1>
      <p className="mt-2 mb-6 text-muted">Everyone with access to this server shares these documents.</p>

      <Dropzone onFiles={addFiles} />

      {uploads.length > 0 && (
        <section aria-labelledby="uploads-title" className="mt-8">
          <div className="flex items-center justify-between gap-4">
            <h2 id="uploads-title" className="text-lg">Uploads</h2>
            {anyFinished && (
              <button type="button" onClick={clearFinished} className="btn btn-small">Clear finished</button>
            )}
          </div>
          <ul className="mt-2 divide-y divide-rule rounded bg-paper" aria-live="polite">
            {uploads.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                <span className="min-w-0 flex-[1_1_12rem] [overflow-wrap:anywhere]">{u.file.name}</span>
                <span className={u.status === 'failed' ? 'text-error' : u.status === 'done' ? 'text-ok' : 'text-muted'}>
                  {STATUS_LABEL[u.status]}
                </span>
                {u.status === 'failed' && u.canRetry && (
                  <button type="button" onClick={() => retryUpload(u.id)} className="btn btn-small">Try again</button>
                )}
                {u.error && (
                  <p className="w-full text-sm text-muted [overflow-wrap:anywhere]">{u.error}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="indexed-title" className="mt-8">
        <h2 id="indexed-title" className="text-lg">Indexed documents</h2>
        <div className="mt-2 space-y-3">
          {error && (
            <Notice
              actions={
                <>
                  {needsKey && (
                    <button type="button" onClick={askForKey} className="btn btn-small">Enter a key</button>
                  )}
                  <button type="button" disabled={loading} onClick={() => void refresh()} className="btn btn-small">
                    Try again
                  </button>
                </>
              }
            >
              {documents ? `This list may be out of date. ${error}` : error}
            </Notice>
          )}
          {!documents && loading && <p className="text-muted">Loading documents…</p>}
          {documents?.length === 0 && (
            <p className="rounded bg-paper p-5 text-muted">
              Nothing indexed yet. Add a PDF above, then ask about it in Chat.
            </p>
          )}
          {documents && documents.length > 0 && (
            <ul className="divide-y divide-rule rounded bg-paper">
              {documents.map((doc) => (
                <DocumentRow key={doc.id} doc={doc} onDelete={remove} />
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  )
}

interface RowProps {
  doc: DocumentListItem
  onDelete: (id: string) => Promise<string | null>
}

function DocumentRow({ doc, onDelete }: RowProps) {
  const [state, setState] = useState<'idle' | 'confirm' | 'deleting'>('idle')
  // Give focus back to the Delete button after the question is dismissed.
  const [answered, setAnswered] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleDelete() {
    setState('deleting')
    setError(await onDelete(doc.id))
    setState('idle')
  }

  return (
    <li className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
      <span className="min-w-0 flex-[1_1_12rem] [overflow-wrap:anywhere]">{doc.filename}</span>
      {state === 'idle' ? (
        <>
          <span className="text-sm text-muted">
            {doc.chunk_count} {doc.chunk_count === 1 ? 'chunk' : 'chunks'}
          </span>
          <button
            type="button"
            autoFocus={answered}
            onClick={() => {
              setAnswered(true)
              setState('confirm')
            }}
            aria-label={`Delete ${doc.filename}`}
            className="btn btn-small"
          >
            Delete
          </button>
        </>
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-sm">Remove from the index for everyone?</span>
          <button
            type="button"
            autoFocus
            disabled={state === 'deleting'}
            onClick={() => setState('idle')}
            className="btn btn-small"
          >
            Keep
          </button>
          <button
            type="button"
            disabled={state === 'deleting'}
            onClick={handleDelete}
            className="btn btn-small btn-danger"
          >
            {state === 'deleting' ? 'Deleting…' : 'Delete'}
          </button>
        </span>
      )}
      {error && <p role="alert" className="w-full text-sm text-error">{error}</p>}
    </li>
  )
}
