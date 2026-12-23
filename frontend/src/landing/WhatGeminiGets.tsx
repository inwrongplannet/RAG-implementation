import demo from './demo.json'

/** The lease again, as the model gets it: the matches, and nothing else of it. */
export default function WhatGeminiGets({ picked }: { picked: number }) {
  const { q, hits } = demo.questions[picked]
  return (
    <figure>
      <p className="font-semibold">What Gemini gets for “{q}”</p>
      <div className="mt-3 bg-paper p-4 sm:p-6">
        <p className="mb-4 border-b border-rule pb-3">{q}</p>
        <ul className="space-y-[5px]">
          {demo.chunks.map((text, i) =>
            hits.includes(i) ? (
              <li key={i} className="py-1 text-sm"><mark className="marked">{text}</mark></li>
            ) : (
              <li key={i} aria-hidden="true" className="redacted h-2 bg-ink" style={{ width: `${text.length / 1.4}%` }} />
            ),
          )}
        </ul>
      </div>
      <figcaption className="mt-3 text-sm text-muted">
        The same sample lease. The other {demo.chunks.length - hits.length} clauses, blacked out here,
        aren't sent with this question. In the app, each finished answer says how many passages and earlier
        turns were sent for it.
      </figcaption>
    </figure>
  )
}
