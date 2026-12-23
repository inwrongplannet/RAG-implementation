import { useState } from 'react'
import demo from './demo.json'

// demo.json holds real output: chunks from the framework's splitter and matches
// from its search. See scripts/build_demo.py. The answers below are written by
// hand, using only what the matched chunks say.
const ANSWERS = [
  { text: '30 days, in writing.', weakMatch: 'Match 2 is about rent' },
  {
    text: "Yes, one small dog, if the landlord agrees in writing. You pay for any damage it causes.",
    weakMatch: 'Match 2 is about the deposit',
  },
  {
    text: 'The landlord, who repairs the heating and plumbing. You have to report the fault within three days.',
    weakMatch: 'Match 2 is about pets',
  },
]

export default function MarkedPage() {
  const [picked, setPicked] = useState(0)
  const { hits } = demo.questions[picked]
  const answer = ANSWERS[picked]

  return (
    <figure className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div>
        <fieldset>
          <legend className="font-semibold">Pick a question about this lease</legend>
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
          <p className="mt-3 text-muted">
            {answer.weakMatch} and doesn't help here. Search returns the closest passages whether or not
            they fit, which is why it's worth being able to read them.
          </p>
        </div>
      </div>

      <ol className="relative space-y-5 rounded-sm bg-paper py-7 shadow-[0_1px_2px_rgb(21_35_43/0.2),0_12px_32px_-12px_rgb(21_35_43/0.3)] sm:space-y-6 sm:py-9">
        <li aria-hidden="true" className="absolute inset-y-0 left-16 border-l border-rule sm:left-20" />
        {demo.chunks.map((text, i) => {
          const rank = hits.indexOf(i)
          return (
            <li key={i} className="flex pr-5 sm:pr-10">
              <span
                className={`mt-[0.2rem] w-16 shrink-0 text-center text-sm sm:w-20 ${
                  rank === -1 ? 'text-muted' : 'font-semibold'
                }`}
              >
                {rank === -1 ? i + 1 : `Match ${rank + 1}`}
                <span className="sr-only">: </span>
              </span>
              <p className="min-w-0 pl-3 leading-[1.85] sm:pl-4">
                {rank === -1 ? text : (
                  <mark className="box-decoration-clone bg-marker py-0.5 text-ink">{text}</mark>
                )}
              </p>
            </li>
          )
        })}
      </ol>

      <figcaption className="text-sm text-muted lg:col-span-2">
        A fixed example, not a live search. The lease is a sample, split and searched by the framework
        itself ({demo.chunkSize}-character passages to fit here; the default is 1,000). The answers were
        written by hand.
      </figcaption>
    </figure>
  )
}
