import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CaretDown } from 'phosphor-react'
import type { SourceChunk } from '../api/client'
import { sharedSentences, type Span } from '../lib/sharedSentences'

interface Props {
  passages: SourceChunk[]
  answer: string
  cached: boolean
}

export default function Passages({ passages, answer, cached }: Props) {
  if (passages.length === 0) {
    return (
      <p className="text-sm text-muted">
        No passages were found, so nothing in your documents backs this answer.{' '}
        <Link to="/documents" className="link">Add documents</Link>
      </p>
    )
  }
  const sentences = sharedSentences(passages.map((p) => p.text), answer)
  return (
    <section aria-label="Retrieved passages">
      <h3 className="text-sm">
        Retrieved passages
        {cached && <span className="font-normal text-muted"> (cached answer)</span>}
      </h3>
      {sentences.some(Boolean) && (
        <p className="mt-1 text-sm text-muted">
          Marked: where the wording is closest to the answer. A place to start reading, not proof.
        </p>
      )}
      <ol className="mt-2 space-y-2">
        {passages.map((p, i) => (
          <Passage key={i} passage={p} sentence={sentences[i]} />
        ))}
      </ol>
    </section>
  )
}

interface PassageProps {
  passage: SourceChunk
  sentence: Span | null
}

function Passage({ passage, sentence }: PassageProps) {
  const [open, setOpen] = useState(false)
  // PDF page indexes from the API start at 0; people count from 1.
  const page = passage.page === null ? null : `page ${passage.page + 1}`
  const { start, end } = sentence ?? { start: 0, end: 0 }
  const marked = passage.text.slice(start, end)
  const rest = passage.text.slice(end)

  return (
    <li className="border-l-4 border-marker bg-paper text-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="block w-full px-3 py-2 text-left hover:bg-marker-soft"
      >
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-semibold" title={passage.source}>
            {passage.source || 'Unknown source'}
          </span>
          {page && <span className="shrink-0 text-muted">{page}</span>}
          <CaretDown size={14} weight="bold" aria-hidden="true" className={`shrink-0 text-muted ${open ? 'rotate-180' : ''}`} />
        </span>
        {!open && (
          <span className="mt-1 line-clamp-2 text-muted [overflow-wrap:anywhere]">
            {start > 0 && '… '}
            {marked && <mark className="marked marked-draw">{marked}</mark>}
            {rest}
          </span>
        )}
      </button>
      {/* Outside the button, so that it can be selected and copied. */}
      {open && (
        <p className="whitespace-pre-wrap px-3 pt-1 pb-3 [overflow-wrap:anywhere]">
          {passage.text.slice(0, start)}
          {marked && <mark className="marked">{marked}</mark>}
          {rest}
        </p>
      )}
    </li>
  )
}
