import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { describeError, getConfig, getReady, type ConfigResponse, type ReadyResponse } from '../api/client'
import Notice from '../components/Notice'
import { useAuth } from '../context/AuthContext'
import { useTitle } from '../lib/useTitle'

type Health = { tone: 'ok' | 'error' | 'unknown'; text: string }

function storeHealth(ready: ReadyResponse): Health {
  if (ready.vector_store?.status === 'ok') return { tone: 'ok', text: 'Working' }
  return { tone: 'error', text: 'Not working. The API logs say why.' }
}

function llmHealth(ready: ReadyResponse): Health {
  // The server checks the store first and never gets to the model if that fails.
  if (ready.vector_store?.status !== 'ok') {
    return { tone: 'unknown', text: 'Not checked, because the vector store failed first' }
  }
  if (ready.llm?.status !== 'ok') {
    return { tone: 'error', text: "Can't be reached. Check LLM_CONFIG__API_KEY and the API logs." }
  }
  if (ready.llm.detail) return { tone: 'unknown', text: 'Set up, but the connection was not tested' }
  return { tone: 'ok', text: 'Reachable' }
}

export default function StatusPage() {
  useTitle('Status')
  const { hasKey, askForKey, forgetKey } = useAuth()
  const [data, setData] = useState<{ config: ConfigResponse; ready: ReadyResponse } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const [config, ready] = await Promise.all([getConfig(), getReady()])
      setData({ config, ready })
      setError(null)
    } catch (err) {
      setData(null)
      setError(describeError(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl">Status</h1>
        <button type="button" disabled={loading} onClick={() => void refresh()} className="btn">
          {loading ? 'Checking…' : 'Check again'}
        </button>
      </div>
      <p className="mt-2 mb-6 text-muted">
        What this server is running. To change it, edit the environment variables and restart the API.
      </p>

      {error && <Notice>{error}</Notice>}
      {!data && loading && <p className="text-muted">Checking the server…</p>}
      {data && (
        <dl className="divide-y divide-rule rounded bg-paper">
          <Row label="Vector store" variable="VECTOR_STORE" value={data.config.vector_store}>
            <HealthText {...storeHealth(data.ready)} />
          </Row>
          <Row label="Language model" variable="LLM_PROVIDER" value={data.config.llm_provider}>
            <HealthText {...llmHealth(data.ready)} />
          </Row>
          <Row
            label="API key required"
            variable="AUTH_ENABLED"
            value={String(data.config.auth_enabled)}
          >
            {data.config.auth_enabled
              ? 'Chat history is private to each key'
              : 'Anyone who can reach this server can use it'}
          </Row>
        </dl>
      )}

      <h2 className="mt-10 text-lg">Your API key</h2>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded bg-paper p-4">
        <p>
          {hasKey
            ? 'This tab is using a key.'
            : data && !data.config.auth_enabled
              ? "This server doesn't need one."
              : 'No key entered in this tab.'}
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={askForKey} className="btn btn-small">
            {hasKey ? 'Change key' : 'Enter a key'}
          </button>
          {hasKey && (
            <button type="button" onClick={forgetKey} className="btn btn-small">Forget key</button>
          )}
        </div>
      </div>
    </div>
  )
}

function Row({ label, variable, value, children }: {
  label: string
  variable: string
  value: string
  children: ReactNode
}) {
  return (
    <div className="grid gap-x-6 gap-y-1 px-4 py-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="font-semibold">{label}</dt>
      <dd>
        <p>{children}</p>
        <p className="mt-0.5 font-mono text-sm text-muted [overflow-wrap:anywhere]">{variable}={value}</p>
      </dd>
    </div>
  )
}

function HealthText({ tone, text }: Health) {
  const color = { ok: 'text-ok', error: 'text-error', unknown: 'text-ink' }[tone]
  return <span className={color}>{text}</span>
}
