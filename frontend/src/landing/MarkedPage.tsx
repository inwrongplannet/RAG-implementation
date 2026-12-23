import { useState } from 'react'
import demo from './demo.json'

// demo.json holds real output: chunk boundaries from the framework's splitter
// and matches from its search. See scripts/build_demo.py. The answers below are
// written by hand, using only what the matched chunks say.
const ANSWERS: { text: string; weakMatch?: string }[] = [
  {
    text: "The new copy replaces the old one. Documents are stored under their file name, so you don't end up with duplicates.",
    weakMatch: 'Match 2 is about file locking',
  },
  { text: 'Only someone who uses the same API key and knows your session ID.' },
  {
    text: 'Yes, with a networked vector store such as Qdrant. FAISS only works for replicas that share one volume on a single host.',
    weakMatch: 'Match 2 is about signing in',
  },
]

interface Segment {
  text: string
  /** Chunks that contain this stretch of text. Two where neighbours overlap. */
  chunks: number[]
  /** The chunk that begins here, if any. */
  starts: number | null
}

const segments: Segment[] = (() => {
  const cuts = [...new Set([0, ...demo.chunks.flat(), demo.text.length])].sort((a, b) => a - b)
  return cuts.slice(0, -1).map((from, i) => {
    const starts = demo.chunks.findIndex(([start]) => start === from)
    return {
      text: demo.text.slice(from, cuts[i + 1]),
      chunks: demo.chunks.flatMap(([start, end], n) => (start <= from && from < end ? [n] : [])),
      starts: starts === -1 ? null : starts,
    }
  })
})()

export default function MarkedPage() {
  const [picked, setPicked] = useState(0)
  const { hits } = demo.questions[picked]
  const answer = ANSWERS[picked]

  return (
    <figure className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div>
        <fieldset>
          <legend className="font-semibold">Pick a question</legend>
          <div className="mt-3 space-y-2">
            {demo.questions.map(({ q }, i) => (
              <label
                key={q}
                className={`flex cursor-pointer items-baseline gap-3 rounded border bg-paper px-4 py-2.5 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-action ${
                  i === picked ? 'border-ink' : 'border-transparent hover:border-muted'
                }`}
              >
                <input
                  type="radio"
                  name="demo-question"
                  checked={i === picked}
                  onChange={() => setPicked(i)}
                  className="translate-y-0.5 accent-ink outline-none"
                />
                {q}
              </label>
            ))}
          </div>
        </fieldset>

        <div aria-live="polite" className="mt-6">
          <p className="font-semibold">Answer</p>
          <p className="mt-1 text-lg">{answer.text}</p>
          {answer.weakMatch && (
            <p className="mt-3 text-muted">
              {answer.weakMatch} and doesn't help here. Search returns the closest chunks whether or not
              they fit, which is why it's worth being able to read them.
            </p>
          )}
        </div>
      </div>

      <div className="relative rounded-sm bg-paper py-7 pr-5 pl-[4.75rem] shadow-[0_1px_2px_rgb(21_35_43/0.2),0_12px_32px_-12px_rgb(21_35_43/0.3)] sm:py-9 sm:pr-10 sm:pl-24">
        <div aria-hidden="true" className="absolute inset-y-0 left-16 border-l border-rule sm:left-20" />
        <p className="whitespace-pre-wrap leading-[1.85] [overflow-wrap:anywhere]">
          {segments.map((s, i) => {
            const rank = s.starts === null ? -1 : hits.indexOf(s.starts)
            const hit = s.chunks.some((c) => hits.includes(c))
            const overlap = s.chunks.length > 1 ? 'underline decoration-dotted decoration-2 underline-offset-4' : ''
            return (
              <span key={i}>
                {s.starts !== null && (
                  <span
                    className={`absolute left-0 mt-[0.2rem] w-16 text-center text-sm sm:w-20 ${
                      rank === -1 ? 'text-muted' : 'font-semibold'
                    }`}
                  >
                    {rank === -1 ? s.starts + 1 : `Match ${rank + 1}`}
                    <span className="sr-only">: </span>
                  </span>
                )}
                {hit ? (
                  <mark className={`box-decoration-clone bg-marker py-0.5 text-ink ${overlap}`}>{s.text}</mark>
                ) : (
                  <span className={overlap}>{s.text}</span>
                )}
              </span>
            )
          })}
        </p>
      </div>

      <figcaption className="text-sm text-muted lg:col-span-2">
        A fixed example, not a live search. The page is an excerpt from this project's README, split and
        searched by the framework itself ({demo.chunkSize}-character chunks to fit here; the default is
        1,000). The answers were written by hand. Dotted underlines show text that two neighbouring chunks
        share.
      </figcaption>
    </figure>
  )
}
