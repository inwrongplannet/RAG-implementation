import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { SourceChunk } from '../api/client'

export default function Passages({ passages, cached }: { passages: SourceChunk[]; cached: boolean }) {
  if (passages.length === 0) {
    return (
      <p className="text-sm text-muted">
        No passages were found, so nothing in your documents backs this answer.{' '}
        <Link to="/documents" className="link">Add documents</Link>
      </p>
    )
  }
  return (
    <section aria-label="Retrieved passages">
      <h3 className="text-sm">
        Retrieved passages
        {cached && <span className="font-normal text-muted"> (cached answer)</span>}
      </h3>
      <ol className="mt-2 space-y-2">
        {passages.map((p, i) => (
          <Passage key={i} passage={p} />
        ))}
      </ol>
    </section>
  )
}

function Passage({ passage }: { passage: SourceChunk }) {
  const [open, setOpen] = useState(false)
  // PDF page indexes from the API start at 0; people count from 1.
  const page = passage.page === null ? null : `page ${passage.page + 1}`

  return (
    <li className="border-l-4 border-marker bg-paper">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="block w-full px-3 py-2 text-left text-sm hover:bg-marker-soft"
      >
        <span className="flex gap-2">
          <span className="min-w-0 flex-1 truncate font-semibold" title={passage.source}>
            {passage.source || 'Unknown source'}
          </span>
          {page && <span className="shrink-0 text-muted">{page}</span>}
        </span>
        <span className={`mt-1 [overflow-wrap:anywhere] ${open ? 'block whitespace-pre-wrap' : 'line-clamp-2 text-muted'}`}>
          {passage.text}
        </span>
      </button>
    </li>
  )
}
