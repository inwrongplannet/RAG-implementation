import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import demo from './demo.json'

// demo.json holds real output: passages from the framework's splitter, and matches
// and distances from its search. See scripts/build_demo.py. Everything below is
// written by hand, using only what the lease and that output say.
const NOTES = [
  {
    answer: 'The landlord, at no charge.',
    note: 'The word “boiler” isn’t anywhere in this lease. Search goes by meaning, so it finds the heating anyway.',
  },
  {
    answer: 'Yes, one small dog, if the landlord agrees in writing. You pay for any damage it causes.',
    note: 'The lease never says “puppy”. Only the first match helps. The other two are just the next closest.',
  },
  {
    answer: 'Give 30 days’ notice in writing.',
    note: 'The clause that answers this came third, behind entry and smoking. You can catch that because you can read them.',
  },
  {
    answer: 'The lease doesn’t say.',
    note: 'Search returns the closest passages even when none of them fit. Here nothing grew much, because nothing is close.',
  },
]

const FAR = 2.1
const NEAR = 1.08

/** 0 for the furthest clauses, 1 for the closest. The same scale serves every
 *  question, so a question the lease can't answer leaves everything small. */
function closeness(distance: number): number {
  const t = Math.min(1, Math.max(0, (FAR - distance) / (FAR - NEAR)))
  return t * t
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

interface Props {
  /** null until the first question is asked, when the whole lease is fine print. */
  picked: number | null
  onPick: (question: number) => void
}

export default function Lease({ picked, onPick }: Props) {
  const [touched, setTouched] = useState(false)
  const [readAll, setReadAll] = useState(false)
  const listRef = useRef<HTMLOListElement>(null)
  const before = useRef<{ top: number; size: number }[] | null>(null)

  function pick(question: number) {
    before.current = listRef.current && measure(listRef.current)
    onPick(question)
  }

  // Show the fine print for a moment, then ask the first question.
  useEffect(() => {
    if (picked !== null) return
    const timer = setTimeout(() => pick(0), reducedMotion() ? 0 : 1100)
    return () => clearTimeout(timer)
  })

  // The new layout applies at once. Each clause then moves and grows from where it
  // was, using transforms only, so that 30 paragraphs don't reflow on every frame.
  useLayoutEffect(() => {
    const from = before.current
    before.current = null
    if (!from || !listRef.current || reducedMotion()) return
    const to = measure(listRef.current)
    const timing = { duration: 550, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
    Array.from(listRef.current.children).forEach((item, i) => {
      item.animate({ transform: [`translateY(${from[i].top - to[i].top}px)`, 'none'] }, timing)
      item.querySelector('p')!.animate({ transform: [`scale(${from[i].size / to[i].size})`, 'none'] }, timing)
    })
  }, [picked, readAll])

  const question = picked === null ? null : demo.questions[picked]

  return (
    <figure>
      <fieldset>
        <legend className="font-semibold">Pick a question about the lease below</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {demo.questions.map(({ q }, i) => (
            <label
              key={q}
              className={`relative cursor-pointer rounded border px-3.5 py-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-action ${
                i === picked ? 'border-ink bg-ink text-paper' : 'border-muted hover:border-ink hover:bg-desk'
              }`}
            >
              <input
                type="radio"
                name="demo-question"
                checked={i === picked}
                onChange={() => {
                  setTouched(true)
                  pick(i)
                }}
                className="sr-only"
              />
              {q}
            </label>
          ))}
        </div>
      </fieldset>

      {/* Silent until someone picks, so that the first answer doesn't interrupt. */}
      <div aria-live={touched ? 'polite' : 'off'} className="mt-6 grid min-h-44 content-start gap-x-10 gap-y-2 sm:min-h-24 md:min-h-14 md:grid-cols-2">
        {picked !== null && (
          <>
            <p className="text-pretty text-xl font-semibold leading-snug">
              <span className="sr-only">Answer: </span>
              {NOTES[picked].answer}
            </p>
            <p className="max-w-lg text-pretty text-muted">{NOTES[picked].note}</p>
          </>
        )}
      </div>

      <ol ref={listRef} aria-label="Sample lease" className="mt-6 overflow-x-clip border-y border-ink py-4">
        {demo.chunks.map((text, i) => {
          const rank = question ? question.hits.indexOf(i) : -1
          const isHit = rank !== -1
          return (
            <li key={i} className={`origin-top-left sm:flex sm:items-baseline ${isHit ? 'py-2' : readAll ? 'py-1.5' : ''}`}>
              <span
                className={`w-20 shrink-0 ${
                  isHit ? 'block text-sm font-semibold' : 'hidden text-[0.625rem] text-muted sm:block'
                }`}
              >
                {isHit ? `Match ${rank + 1}` : i + 1}
                <span className="sr-only">: </span>
              </span>
              <p
                className={`clause min-w-0 origin-top-left ${isHit ? 'clause-hit' : ''} ${
                  readAll ? 'clause-read' : isHit ? '' : 'truncate sm:whitespace-normal'
                }`}
                style={{ '--closeness': question ? closeness(question.distances[i]) : 0 } as CSSProperties}
              >
                {isHit ? <mark key={picked} className="marked marked-draw">{text}</mark> : text}
              </p>
            </li>
          )
        })}
      </ol>

      <div className="mt-4 flex flex-wrap items-start gap-x-10 gap-y-4">
        <button
          type="button"
          aria-pressed={readAll}
          onClick={() => {
            before.current = listRef.current && measure(listRef.current)
            setReadAll(!readAll)
          }}
          className="btn btn-small"
        >
          Show every clause at reading size
        </button>
        <figcaption className="min-w-0 max-w-3xl flex-[1_1_18rem] text-sm text-muted">
          The closer a clause is to the question, the larger its type. The three closest are marked. This
          is a fixed example, not a live search: the lease is a sample, but the framework itself split and
          searched it ({demo.chunkSize}-character passages and three matches to fit here; the defaults are
          1,000 and five). The answers and notes were written by hand. In the app, passages are listed
          beside the answer, all in the same size.
        </figcaption>
      </div>
    </figure>
  )
}

function measure(list: HTMLOListElement) {
  return Array.from(list.children, (item) => ({
    top: (item as HTMLElement).offsetTop,
    size: parseFloat(getComputedStyle(item.querySelector('p')!).fontSize),
  }))
}
