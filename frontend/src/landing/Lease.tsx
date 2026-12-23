import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import demo from './demo.json'

// demo.json holds real output: passages from the framework's splitter, and matches
// and distances from its search. See scripts/build_demo.py. Everything below is
// written by hand, using only what the lease and that output say.
const NOTES = [
  {
    answer: 'The landlord, at no charge.',
    note: 'The word “boiler” isn’t in this lease. Search goes by meaning, so it finds the heating anyway.',
  },
  {
    answer: 'Yes, one small dog, if the landlord agrees in writing.',
    note: 'The lease never says “puppy”. Only one match helps. The other two are just the next closest.',
  },
  {
    answer: 'Give 30 days’ notice in writing.',
    note: 'The clause that answers this came third, behind entry and smoking. You can catch that because you can read them.',
  },
  {
    answer: 'The lease doesn’t say.',
    note: 'Yet these matches scored closer than the clause that answers “How do I get out of this early?”. Close isn’t the same as right.',
  },
]

const FAR = 2.1
const NEAR = 1.08

/** 0 for the furthest clauses, 1 for the closest, on one scale for every question. */
function closeness(distance: number): number {
  const t = Math.min(1, Math.max(0, (FAR - distance) / (FAR - NEAR)))
  return t * t
}

interface Props {
  picked: number
  onPick: (question: number) => void
}

export default function Lease({ picked, onPick }: Props) {
  const [touched, setTouched] = useState(false)
  const [readAll, setReadAll] = useState(false)
  const listRef = useRef<HTMLOListElement>(null)
  const before = useRef<Place[] | null>(null)

  function change(apply: () => void) {
    before.current = listRef.current && measure(listRef.current)
    apply()
  }

  // The new layout applies at once. Each clause then moves and grows from where it
  // was, using transforms only, so that 30 paragraphs don't reflow on every frame.
  useLayoutEffect(() => {
    const from = before.current
    before.current = null
    if (!from || !listRef.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timing = { duration: 550, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }
    measure(listRef.current).forEach((to, i) => {
      // Clauses folded away on small screens have no place to move from or to.
      if (!from[i].shown || !to.shown) return
      to.item.animate({ transform: [`translateY(${from[i].top - to.top}px)`, 'none'] }, timing)
      to.text.animate({ transform: [`scale(${from[i].size / to.size})`, 'none'] }, timing)
    })
  }, [picked, readAll])

  const { hits, distances } = demo.questions[picked]

  return (
    <figure className="grid gap-x-10 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div className="lg:sticky lg:top-6 lg:self-start">
        <fieldset>
          <legend className="font-semibold">Pick a question about this lease</legend>
          <div className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-1">
            {demo.questions.map(({ q }, i) => (
              <label
                key={q}
                className={`relative flex cursor-pointer items-center rounded border px-3 py-2 leading-snug max-sm:text-[0.9375rem] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-action ${
                  i === picked ? 'border-ink bg-ink text-paper' : 'border-muted hover:border-ink hover:bg-desk'
                }`}
              >
                <input
                  type="radio"
                  name="demo-question"
                  checked={i === picked}
                  onChange={() =>
                    change(() => {
                      setTouched(true)
                      onPick(i)
                    })
                  }
                  className="sr-only"
                />
                {q}
              </label>
            ))}
          </div>
        </fieldset>

        <div aria-live="polite" className="mt-4 lg:mt-6">
          <p className="text-pretty text-lg font-semibold leading-snug sm:text-xl">
            <span className="sr-only">Answer: </span>
            {NOTES[picked].answer}
          </p>
          <p className="mt-1.5 text-pretty text-muted max-sm:text-sm">{NOTES[picked].note}</p>
        </div>
      </div>

      <div className="mt-4 min-w-0 lg:mt-0">
        <button
          type="button"
          aria-pressed={readAll}
          onClick={() => change(() => setReadAll(!readAll))}
          className="btn btn-small aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper"
        >
          Show every clause at reading size
        </button>

        <ol ref={listRef} aria-label="Sample lease" className="mt-3 overflow-x-clip border-y border-ink py-2 lg:py-4">
          {demo.chunks.map((text, i) => {
            const rank = hits.indexOf(i)
            const isHit = rank !== -1
            const folded = !isHit && !readAll
            // The first clause of a run of non-matches also announces the whole run.
            const run = folded && (i === 0 || hits.includes(i - 1)) ? runLength(hits, i) : 0
            return (
              <Fragment key={i}>
                {run > 0 && (
                  <li className="flex items-center gap-3 py-1 text-xs text-muted lg:hidden">
                    {run} {run === 1 ? 'clause' : 'clauses'} not matched
                    <span aria-hidden="true" className="folded flex-1" />
                  </li>
                )}
                <li
                  data-clause
                  className={`origin-top-left ${folded ? 'hidden lg:flex lg:items-baseline' : 'py-1.5 sm:flex sm:items-baseline'}`}
                >
                  <span
                    className={`w-16 shrink-0 ${
                      isHit ? 'block text-sm font-semibold' : 'hidden text-[0.6875rem] text-muted sm:block'
                    }`}
                  >
                    {isHit ? `Match ${rank + 1}` : i + 1}
                    <span className="sr-only">: </span>
                  </span>
                  <p
                    className={`clause min-w-0 origin-top-left ${readAll ? 'clause-read' : ''}`}
                    style={{ '--closeness': closeness(distances[i]) } as CSSProperties}
                  >
                    {isHit ? (
                      <mark key={picked} className={`marked ${touched ? 'marked-draw' : ''}`}>{text}</mark>
                    ) : text}
                  </p>
                </li>
              </Fragment>
            )
          })}
        </ol>

        <figcaption className="mt-4 text-sm text-muted">
          The closer a clause scores to the question, the larger its type. The three closest are marked.
          This is a fixed example, not a live search: the lease is a sample, but the framework itself split
          and searched it ({demo.chunkSize}-character passages and three matches to fit here; the defaults
          are 1,000 and five). The answers and notes were written by hand. In the app, passages are listed
          beside the answer, all in the same size.
        </figcaption>
      </div>
    </figure>
  )
}

/** How many clauses in a row, from this one on, are not matches. */
function runLength(hits: number[], start: number): number {
  let end = start
  while (end < demo.chunks.length && !hits.includes(end)) end++
  return end - start
}

interface Place {
  item: HTMLElement
  text: HTMLElement
  shown: boolean
  top: number
  size: number
}

function measure(list: HTMLOListElement): Place[] {
  return Array.from(list.querySelectorAll<HTMLElement>('[data-clause]'), (item) => {
    const text = item.querySelector('p')!
    return {
      item,
      text,
      shown: item.offsetParent !== null,
      top: item.offsetTop,
      size: parseFloat(getComputedStyle(text).fontSize),
    }
  })
}
