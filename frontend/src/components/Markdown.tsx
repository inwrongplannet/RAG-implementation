import type { ReactNode } from 'react'

/** A small, safe subset of Markdown for model output: paragraphs, headings,
 *  nested lists, tables, bold, italic and code, built as React elements. Links
 *  and images are left as plain text on purpose: a document could trick the model
 *  into writing one that leaks data. Anything unrecognised or unfinished shows as
 *  typed. */
export default function Markdown({ text }: { text: string }) {
  return <div className="space-y-3 [overflow-wrap:anywhere]">{blocks(text.split('\n'))}</div>
}

const ITEM = /^(\s*)(?:[-*+]|(\d+)[.)])\s+/
const HEADING = /^#{1,6}\s+/
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/
const TABLE_DIVIDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/

const isFence = (line: string) => line.trimStart().startsWith('```')
const indentOf = (line: string) => line.length - line.trimStart().length

function blocks(lines: string[]): ReactNode[] {
  const out: ReactNode[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const key = out.length

    if (!line.trim()) {
      i++
    } else if (isFence(line)) {
      const code: string[] = []
      for (i++; i < lines.length && !isFence(lines[i]); i++) code.push(lines[i])
      i++
      out.push(<pre key={key} tabIndex={0} className="code">{code.join('\n')}</pre>)
    } else if (RULE.test(line)) {
      out.push(<hr key={key} className="border-rule" />)
      i++
    } else if (ITEM.test(line)) {
      out.push(list(key))
    } else if (HEADING.test(line)) {
      out.push(<p key={key} className="font-semibold">{inline(line.replace(HEADING, ''))}</p>)
      i++
    } else if (startsTable(i)) {
      out.push(table(key))
    } else {
      const para = [lines[i++]]
      while (i < lines.length && lines[i].trim() && !startsBlock(i)) para.push(lines[i++])
      out.push(<p key={key} className="whitespace-pre-wrap">{inline(para.join('\n'))}</p>)
    }
  }
  return out

  function startsTable(at: number): boolean {
    return lines[at].includes('|') && lines[at + 1]?.includes('|') && TABLE_DIVIDER.test(lines[at + 1])
  }

  function startsBlock(at: number): boolean {
    const line = lines[at]
    return ITEM.test(line) || HEADING.test(line) || RULE.test(line) || isFence(line) || startsTable(at)
  }

  /** Reads one list. Lines indented further than an item's marker belong to that
   *  item and are read as blocks of their own, which is how lists nest. */
  function list(key: number): ReactNode {
    const start = ITEM.exec(lines[i])![2]
    const items: ReactNode[] = []

    while (i < lines.length) {
      const marker = ITEM.exec(lines[i])
      if (!marker || !marker[2] !== !start || RULE.test(lines[i])) break

      const body = [lines[i++].slice(marker[0].length)]
      while (i < lines.length) {
        // A blank line only ends the item if what follows is not indented.
        const next = lines.slice(i).find((l) => l.trim())
        if (next === undefined || indentOf(next) <= marker[1].length) break
        body.push(lines[i++])
      }
      const inner = Math.min(...body.slice(1).filter((l) => l.trim()).map(indentOf))
      items.push(
        <li key={items.length} className="space-y-1">
          {blocks(body.map((l, n) => (n === 0 ? l : l.slice(inner))))}
        </li>,
      )
      let next = i
      while (next < lines.length && !lines[next].trim()) next++
      if (next < lines.length && ITEM.test(lines[next])) i = next
    }

    return start
      ? <ol key={key} start={Number(start)} className="list-decimal space-y-1 pl-6">{items}</ol>
      : <ul key={key} className="list-disc space-y-1 pl-6">{items}</ul>
  }

  function table(key: number): ReactNode {
    const head = cells(lines[i])
    const rows: string[][] = []
    for (i += 2; i < lines.length && lines[i].includes('|'); i++) rows.push(cells(lines[i]))
    return (
      <div key={key} tabIndex={0} role="group" aria-label="Table" className="overflow-x-auto">
        <table className="text-left text-[0.9375rem] [overflow-wrap:normal]">
          <thead>
            <tr>{head.map((c, n) => <th key={n} className="border-b border-muted py-1.5 pr-5 align-bottom font-semibold">{inline(c)}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {head.map((_, n) => <td key={n} className="border-b border-rule py-1.5 pr-5 align-top">{inline(row[n] ?? '')}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
}

function cells(row: string): string[] {
  return row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
}

function inline(text: string): ReactNode[] {
  // An italic must hug its text and stand apart from words, so "5 * 3 * 2" and "2*3*4" stay as typed.
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|(?<![\w*])\*[^\s*](?:[^*\n]*[^\s*])?\*(?![\w*]))/).map((part, i) => {
    if (i % 2 === 0) return part
    if (part.startsWith('`')) {
      return <code key={i} className="rounded-sm bg-paper px-1 font-mono text-[0.9em]">{part.slice(1, -1)}</code>
    }
    if (part.startsWith('**')) return <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>
    return <em key={i}>{part.slice(1, -1)}</em>
  })
}
