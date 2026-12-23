import { memo, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUp, Stop } from 'phosphor-react'
import { useAuth } from '../context/AuthContext'
import { useChat, type Turn } from '../context/ChatContext'
import Markdown from '../components/Markdown'
import Notice from '../components/Notice'
import Passages from '../components/Passages'

export default function ChatPage() {
  const { turns, isStreaming, ask, retry, stop, newChat } = useChat()
  const [input, setInput] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  // Follow the answer only while the reader is at the bottom.
  const following = useRef(true)

  useEffect(() => {
    const el = listRef.current
    // The passages arrive last; scrolling to them would push the answer away.
    if (el && following.current && turns.at(-1)?.status !== 'done') el.scrollTop = el.scrollHeight
  }, [turns])

  function handleScroll() {
    const el = listRef.current
    if (el) following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }

  function handleSubmit(e?: FormEvent) {
    e?.preventDefault()
    const question = input.trim()
    if (!question || isStreaming) return
    following.current = true
    setInput('')
    ask(question)
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      handleSubmit()
    }
  }

  const last = turns.at(-1)
  const announcement = !last
    ? ''
    : { streaming: 'Answering', done: 'Answer ready', stopped: 'Answer stopped', failed: '' }[last.status]

  return (
    <div className="flex h-full flex-col">
      <h1 className="sr-only">Chat</h1>
      <p role="status" className="sr-only">{announcement}</p>

      <div ref={listRef} onScroll={handleScroll} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          {turns.length === 0 ? (
            <div className="max-w-xl pt-[14vh]">
              <h2 className="text-3xl">What do you want to find?</h2>
              <p className="mt-3 text-lg text-muted">
                Answers are written from the PDFs indexed on this server, with the passages that were
                used shown next to them.
              </p>
              <p className="mt-3">
                Nothing indexed yet? <Link to="/documents" className="link">Add documents</Link>
              </p>
            </div>
          ) : (
            turns.map((turn) => <TurnView key={turn.id} turn={turn} canRetry={!isStreaming} onRetry={retry} />)
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-rule bg-paper">
        <form onSubmit={handleSubmit} className="mx-auto flex max-w-6xl items-end gap-2 px-4 py-3 sm:px-6">
          {turns.length > 0 && (
            <button
              type="button"
              onClick={() => {
                newChat()
                inputRef.current?.focus()
              }}
              className="btn"
            >
              New chat
            </button>
          )}
          <label htmlFor="question" className="sr-only">Your question</label>
          <textarea
            id="question"
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask a question"
            className="field max-h-40 min-w-0 flex-1 resize-none [field-sizing:content]"
          />
          {isStreaming ? (
            <button type="button" onClick={stop} className="btn">
              <Stop size={16} weight="fill" aria-hidden="true" />
              Stop
            </button>
          ) : (
            <button type="submit" disabled={!input.trim()} className="btn btn-primary">
              <ArrowUp size={16} weight="bold" aria-hidden="true" />
              Ask
            </button>
          )}
        </form>
      </div>
    </div>
  )
}

interface TurnProps {
  turn: Turn
  canRetry: boolean
  onRetry: (turn: Turn) => void
}

const TurnView = memo(function TurnView({ turn, canRetry, onRetry }: TurnProps) {
  const { askForKey } = useAuth()
  return (
    <article className="border-b border-rule py-8 last:border-0">
      <h2 className="max-w-[44rem] whitespace-pre-wrap text-xl [overflow-wrap:anywhere]">{turn.question}</h2>
      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,44rem)_minmax(0,1fr)] lg:gap-10">
        <div className="space-y-4">
          {turn.answer && <Markdown text={turn.answer} />}
          {turn.status === 'streaming' && !turn.answer && (
            <p className="text-muted">Searching your documents…</p>
          )}
          {turn.status === 'done' && !turn.answer && (
            <p className="text-muted">The model returned an empty answer. Try rephrasing the question.</p>
          )}
          {turn.status === 'stopped' && (
            <p className="text-sm text-muted">
              Stopped.{' '}
              {canRetry && (
                <button type="button" onClick={() => onRetry(turn)} className="link">Ask again</button>
              )}
            </p>
          )}
          {turn.status === 'failed' && (
            <Notice
              actions={
                <>
                  {turn.needsKey && (
                    <button type="button" onClick={askForKey} className="btn btn-small">Enter a key</button>
                  )}
                  <button type="button" disabled={!canRetry} onClick={() => onRetry(turn)} className="btn btn-small">
                    Ask again
                  </button>
                </>
              }
            >
              {turn.error}
            </Notice>
          )}
        </div>
        {turn.passages && <Passages passages={turn.passages} cached={turn.cached} />}
      </div>
    </article>
  )
})
