// Words that say nothing about the subject. Shorter words are skipped anyway.
const COMMON = new Set(
  ('about above after also another been before being between both could does each either from have here into ' +
    'itself just more most much must only other over same shall should some such than that their them then there ' +
    'these they this those under upon very were what when where which while will with within would your')
    .split(' '),
)

/** The words worth comparing. Numbers count whatever their length. */
function keywords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return new Set(
    words.filter((w) => /\p{N}/u.test(w) || (w.length > 3 && !COMMON.has(w))).map((w) => (w.length > 4 ? w.replace(/s$/, '') : w)),
  )
}

const LONGEST = 400

/** For each passage, where its short preview should start: at the sentence sharing
 *  the most words with the answer, or 0 for the beginning. Passages about one subject
 *  all repeat a few words, so a sentence needs at least two shared words and over half
 *  as many as the best one found in any passage.
 *  Don't highlight the result: when the model says it found nothing, the sentence
 *  closest in wording can look like support for an answer that isn't there. */
export function previewStarts(passages: string[], answer: string): number[] {
  const wanted = keywords(answer)
  const best = passages.map((passage) => {
    let start = 0
    let most = 0
    for (const match of passage.matchAll(/\S[\s\S]*?(?:[.!?](?=\s|$)|(?=\n\s*\n)|$)/g)) {
      // A "sentence" this long is a table or a list without full stops.
      if (match[0].length > LONGEST) continue
      const shared = [...keywords(match[0])].filter((w) => wanted.has(w)).length
      if (shared > most) {
        most = shared
        start = match.index
      }
    }
    return { start, most }
  })
  const top = Math.max(...best.map((b) => b.most))
  return best.map(({ start, most }) => (most >= 2 && most > top / 2 ? start : 0))
}
