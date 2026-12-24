import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CaretDown } from 'phosphor-react'
import type { SourceChunk } from '../api/client'
import { previewStarts } from '../lib/previewStarts'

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
  const starts = previewStarts(passages.map((p) => p.text), answer)
  return (
    <section aria-label="Retrieved passages">
      <h3 className="text-sm">
        Retrieved passages
        {cached && <span className="font-normal text-muted"> (cached answer)</span>}
      </h3>
      <ol className="mt-2 space-y-2">
        {passages.map((p, i) => (
          <Passage key={i} passage={p} previewStart={starts[i]} />
        ))}
      </ol>
    </section>
  )
}

interface PassageProps {
  passage: SourceChunk
  previewStart: number
}

function Passage({ passage, previewStart }: PassageProps) {
  const [open, setOpen] = useState(false)
  // PDF page indexes from the API start at 0; people count from 1.
  const page = passage.page === null ? null : `page ${passage.page + 1}`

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
            {previewStart > 0 && '… '}
            {passage.text.slice(previewStart)}
          </span>
        )}
      </button>
      {/* Outside the button, so that it can be selected and copied. */}
      {open && <p className="whitespace-pre-wrap px-3 pt-1 pb-3 [overflow-wrap:anywhere]">{passage.text}</p>}
    </li>
  )
}
