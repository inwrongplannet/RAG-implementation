import {
  createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode,
} from 'react'
import { describeError, isAuthError, postQuery, type SourceChunk } from '../api/client'
import { newId } from '../lib/id'
import { useAuth } from './AuthContext'

export interface Turn {
  id: string
  question: string
  answer: string
  /** null until the server has sent them, at the end of the answer. */
  passages: SourceChunk[] | null
  cached: boolean
  /** Earlier turns the model was sent, as counted by the server; null if it didn't say. */
  historyTurns: number | null
  status: 'streaming' | 'done' | 'stopped' | 'failed'
  error: string | null
  needsKey: boolean
}

type Action =
  | { type: 'START'; id: string; question: string }
  | { type: 'TOKEN'; id: string; token: string }
  | { type: 'PATCH'; id: string; patch: Partial<Turn> }
  | { type: 'CLEAR' }

function reducer(turns: Turn[], action: Action): Turn[] {
  switch (action.type) {
    case 'START': {
      const turn: Turn = {
        id: action.id,
        question: action.question,
        answer: '',
        passages: null,
        cached: false,
        historyTurns: null,
        status: 'streaming',
        error: null,
        needsKey: false,
      }
      // Asking again replaces the failed attempt instead of repeating the question.
      return turns.some((t) => t.id === action.id)
        ? turns.map((t) => (t.id === action.id ? turn : t))
        : [...turns, turn]
    }
    case 'TOKEN':
      return turns.map((t) => (t.id === action.id ? { ...t, answer: t.answer + action.token } : t))
    case 'PATCH':
      return turns.map((t) => (t.id === action.id ? { ...t, ...action.patch } : t))
    case 'CLEAR':
      return []
  }
}

interface ChatContextType {
  turns: Turn[]
  isStreaming: boolean
  /** The question being typed. Kept here so that it survives a look at another page. */
  draft: string
  setDraft: (text: string) => void
  ask: (question: string) => void
  retry: (turn: Turn) => void
  stop: () => void
  newChat: () => void
}

const ChatContext = createContext<ChatContextType | null>(null)

export function ChatProvider({ children }: { children: ReactNode }) {
  const { keyVersion } = useAuth()
  const [turns, dispatch] = useReducer(reducer, [])
  const [draft, setDraft] = useState('')
  const sessionId = useRef('')
  const controller = useRef<AbortController | null>(null)

  const run = useCallback(async (id: string, question: string) => {
    const abort = new AbortController()
    controller.current = abort
    sessionId.current ||= newId()
    dispatch({ type: 'START', id, question })

    let finished = false
    const finish = (patch: Partial<Turn>) => {
      finished = true
      dispatch({ type: 'PATCH', id, patch })
    }

    try {
      await postQuery(
        { query: question, session_id: sessionId.current },
        (event) => {
          if (event.type === 'token') {
            dispatch({ type: 'TOKEN', id, token: event.content })
          } else if (event.type === 'metadata') {
            finish({
              status: 'done',
              passages: event.sources,
              cached: event.cached,
              historyTurns: event.history_turns ?? null,
            })
          } else {
            finish({ status: 'failed', error: event.detail })
          }
        },
        abort.signal,
      )
      // The passages always come last, so a stream without them was cut short.
      if (!finished) {
        finish({ status: 'failed', error: 'The connection closed before the answer was complete.' })
      }
    } catch (err) {
      if (abort.signal.aborted) finish({ status: 'stopped' })
      else finish({ status: 'failed', error: describeError(err), needsKey: isAuthError(err) })
    }
  }, [])

  const isStreaming = turns.some((t) => t.status === 'streaming')

  const ask = useCallback((question: string) => void run(newId(), question), [run])
  const retry = useCallback((turn: Turn) => void run(turn.id, turn.question), [run])
  const stop = useCallback(() => controller.current?.abort(), [])
  const newChat = useCallback(() => {
    controller.current?.abort()
    sessionId.current = ''
    dispatch({ type: 'CLEAR' })
  }, [])

  // A question that was turned away for want of a key goes out again once there is one.
  const blocked = useRef<Turn | undefined>(undefined)
  useEffect(() => {
    const last = turns.at(-1)
    blocked.current = last?.needsKey ? last : undefined
  }, [turns])
  useEffect(() => {
    if (keyVersion > 0 && blocked.current) retry(blocked.current)
  }, [keyVersion, retry])

  const value = useMemo(
    () => ({ turns, isStreaming, draft, setDraft, ask, retry, stop, newChat }),
    [turns, isStreaming, draft, ask, retry, stop, newChat],
  )
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>
}

export function useChat(): ChatContextType {
  const ctx = useContext(ChatContext)
  if (!ctx) throw new Error('useChat must be used within ChatProvider')
  return ctx
}
