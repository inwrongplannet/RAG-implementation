import { memo, useLayoutEffect, useRef, type FormEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUp, Plus, Stop } from 'phosphor-react'
import { useAuth } from '../context/AuthContext'
import { useChat, type Turn } from '../context/ChatContext'
import Markdown from '../components/Markdown'
import Notice from '../components/Notice'
import Passages from '../components/Passages'
import { useTitle } from '../lib/useTitle'

export default function ChatPage() {
  useTitle('Chat')
  const { turns, isStreaming, draft, setDraft, ask, retry, stop, newChat } = useChat()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const last = turns.at(-1)

  // Put the newest question at the top and leave it there: the answer is then read
  // from its start, with its passages in view, however long or fast it comes in.
  useLayoutEffect(() => {
    const list = listRef.current
    const article = list?.querySelector('article:last-of-type')
    if (list && article) list.scrollTop += article.getBoundingClientRect().top - list.getBoundingClientRect().top
  }, [last?.id])

  function handleSubmit(e?: FormEvent) {
    e?.preventDefault()
    const question = draft.trim()
    if (!question || isStreaming) return
    setDraft('')
    ask(question)
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      handleSubmit()
    }
  }

  const announcement = !last
    ? ''
    : { streaming: 'Answering', done: 'Answer ready', stopped: 'Answer stopped', failed: '' }[last.status]

  return (
    <div className="flex h-full flex-col">
      <h1 className="sr-only">Chat</h1>
      <p role="status" className="sr-only">{announcement}</p>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto [container-type:size]">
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
              className="btn px-2.5 sm:px-4"
            >
              <Plus size={16} weight="bold" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">New chat</span>
            </button>
          )}
          <label htmlFor="question" className="sr-only">Your question</label>
          <textarea
            id="question"
            ref={inputRef}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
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
            <button type="submit" disabled={!draft.trim()} className="btn btn-primary">
              <ArrowUp size={16} weight="bold" aria-hidden="true" />
              Ask
            </button>
          )}
        </form>
      </div>
    </div>
  )
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** Only about the language model: tracing, if the operator turns it on, is separate. */
function whatWasSent({ cached, passages, historyTurns }: Turn): string {
  if (cached) return 'Nothing was sent to the language model. This answer came from the cache.'
  const sent = ['your question']
  if (passages?.length) sent.push(count(passages.length, 'passage'))
  // An older server doesn't say how many, so don't let the list look complete.
  if (historyTurns === null) sent.push('any earlier turns of this chat')
  else if (historyTurns > 0) sent.push(count(historyTurns, 'earlier turn'))
  return `Sent to the language model: ${new Intl.ListFormat('en-GB').format(sent)}.`
}

interface TurnProps {
  turn: Turn
  canRetry: boolean
  onRetry: (turn: Turn) => void
}

const TurnView = memo(function TurnView({ turn, canRetry, onRetry }: TurnProps) {
  const { askForKey } = useAuth()
  return (
    <article className="border-b border-rule py-8 last:min-h-[100cqh] last:border-0">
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
          {turn.status === 'done' && <p className="text-sm text-muted">{whatWasSent(turn)}</p>}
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
        {turn.passages && <Passages passages={turn.passages} answer={turn.answer} cached={turn.cached} />}
      </div>
    </article>
  )
})
