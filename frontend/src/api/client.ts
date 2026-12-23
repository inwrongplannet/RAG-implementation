const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

let _apiKey: string | null = null
let _onUnauthorized: (() => void) | null = null

export function setApiKey(key: string | null) {
  _apiKey = key
}

/** Called when the server rejects a request for lack of a valid key (401).
 *  A valid key without the right scope (403) is reported by the caller instead,
 *  because asking for "a key" would not explain the problem. */
export function onUnauthorized(cb: () => void) {
  _onUnauthorized = cb
}

async function toApiError(res: Response): Promise<ApiError> {
  const body = await res.json().catch(() => ({}))
  if (res.status === 401) _onUnauthorized?.()
  const detail = typeof body.detail === 'string' ? body.detail : null
  return new ApiError(res.status, detail ?? `The server answered with error ${res.status}.`)
}

/** Turn any failure into a sentence that says what to do next. */
export function describeError(err: unknown): string {
  // 502 and 504 come from a proxy that got no answer from the API.
  if (!(err instanceof ApiError) || err.status === 502 || err.status === 504) {
    return "Can't reach the API server. Check that it is running, then try again."
  }
  if (err.status === 401) return 'This server needs a valid API key.'
  if (err.status === 403) {
    if (err.message.includes("'ingest'")) {
      return "Your API key can't manage documents. Use a key with the “ingest” scope."
    }
    if (err.message.includes("'query'")) {
      return "Your API key can't ask questions. Use a key with the “query” scope."
    }
  }
  if (err.status === 429) return 'Too many requests. Wait a minute, then try again.'
  return err.message
}

export function isAuthError(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.status === 403)
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  const h: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extra,
  }
  if (_apiKey) {
    h['Authorization'] = `Bearer ${_apiKey}`
  }
  return h
}

export interface SourceChunk {
  text: string
  source: string
  page: number | null
}

export interface QueryRequest {
  query: string
  session_id: string
  top_k?: number
}

export interface DocumentUploadResponse {
  job_id: string
  status: 'queued' | 'done'
}

export interface DocumentListItem {
  id: string
  filename: string
  chunk_count: number
}

export interface DocumentListResponse {
  documents: DocumentListItem[]
}

export interface JobStatusResponse {
  job_id: string
  status: 'queued' | 'processing' | 'done' | 'failed'
  error: string | null
}

export interface DeleteResponse {
  status: string
  id: string
}

export interface ConfigResponse {
  vector_store: string
  llm_provider: string
  auth_enabled: boolean
}

export interface ReadyResponse {
  status: 'ok' | 'not_ready'
  detail?: string
  vector_store?: { status: 'ok' | 'not_ready'; detail?: string | null }
  llm?: { status: 'ok' | 'not_ready'; detail?: string | null }
}

export type SSEEvent =
  | { type: 'token'; content: string }
  | { type: 'metadata'; sources: SourceChunk[]; cached: boolean; history_turns?: number | null }
  | { type: 'error'; detail: string }

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${BASE_URL}${path}`
  const res = await fetch(url, {
    ...init,
    headers: { ...headers(), ...init?.headers },
  })
  if (!res.ok) {
    throw await toApiError(res)
  }
  return res.json() as Promise<T>
}

export async function postQuery(
  req: QueryRequest,
  onEvent: (event: SSEEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const url = `${BASE_URL}/v1/query`
  const resp = await fetch(url, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(req),
    signal,
  })

  if (!resp.ok) {
    throw await toApiError(resp)
  }

  const reader = resp.body?.getReader()
  if (!reader) throw new Error('No response body')

  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data: ')) continue
      let event: SSEEvent
      try {
        event = JSON.parse(trimmed.slice(6)) as SSEEvent
      } catch {
        continue
      }
      onEvent(event)
    }
  }
}

export async function uploadDocument(file: File): Promise<DocumentUploadResponse> {
  const form = new FormData()
  form.append('file', file)
  const url = `${BASE_URL}/v1/documents`
  const h: Record<string, string> = {}
  if (_apiKey) h['Authorization'] = `Bearer ${_apiKey}`
  const res = await fetch(url, { method: 'POST', headers: h, body: form })
  if (!res.ok) {
    throw await toApiError(res)
  }
  return res.json()
}

export async function listDocuments(): Promise<DocumentListResponse> {
  return request<DocumentListResponse>('/v1/documents')
}

export async function getDocumentStatus(jobId: string): Promise<JobStatusResponse> {
  return request<JobStatusResponse>(`/v1/documents/${encodeURIComponent(jobId)}`)
}

export async function deleteDocument(id: string): Promise<DeleteResponse> {
  return request<DeleteResponse>(`/v1/documents/${encodeURIComponent(id)}`, { method: 'DELETE' })
}


/** Readiness. A 503 is a normal answer here: its body says what is not ready. */
export async function getReady(): Promise<ReadyResponse> {
  const res = await fetch(`${BASE_URL}/v1/ready`)
  if (!res.ok && res.status !== 503) throw await toApiError(res)
  return res.json()
}

export async function getConfig(): Promise<ConfigResponse> {
  return request<ConfigResponse>('/v1/config')
}
