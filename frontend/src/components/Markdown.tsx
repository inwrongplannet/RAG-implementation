import type { ReactNode } from 'react'

/** A small, safe subset of Markdown for model output: paragraphs, headings,
 *  lists, bold and code, built as React elements. Links and images are left as
 *  plain text on purpose: a document could trick the model into writing one that
 *  leaks data. Anything unrecognised or unfinished shows as typed. */
export default function Markdown({ text }: { text: string }) {
  return <div className="space-y-3 [overflow-wrap:anywhere]">{blocks(text)}</div>
}

const BULLET = /^\s*[-*+]\s+/
const NUMBER = /^\s*(\d+)[.)]\s+/

function blocks(text: string): ReactNode[] {
  const lines = text.split('\n')
  const out: ReactNode[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    if (!line.trim()) {
      i++
    } else if (line.trimStart().startsWith('```')) {
      const code: string[] = []
      for (i++; i < lines.length && !lines[i].trimStart().startsWith('```'); i++) code.push(lines[i])
      i++
      out.push(<pre key={out.length} tabIndex={0} className="code">{code.join('\n')}</pre>)
    } else if (BULLET.test(line)) {
      out.push(<ul key={out.length} className="list-disc space-y-1 pl-6">{items(BULLET)}</ul>)
    } else if (NUMBER.test(line)) {
      const start = Number(NUMBER.exec(line)![1])
      out.push(<ol key={out.length} start={start} className="list-decimal space-y-1 pl-6">{items(NUMBER)}</ol>)
    } else if (/^#{1,6}\s/.test(line)) {
      out.push(<p key={out.length} className="font-semibold">{inline(line.replace(/^#+\s+/, ''))}</p>)
      i++
    } else {
      const para: string[] = []
      while (i < lines.length && lines[i].trim() && (para.length === 0 || !startsBlock(lines[i]))) {
        para.push(lines[i++])
      }
      out.push(<p key={out.length} className="whitespace-pre-wrap">{inline(para.join('\n'))}</p>)
    }
  }
  return out

  function items(marker: RegExp): ReactNode[] {
    const found: ReactNode[] = []
    for (; i < lines.length && marker.test(lines[i]); i++) {
      found.push(<li key={found.length}>{inline(lines[i].replace(marker, ''))}</li>)
    }
    return found
  }
}

function startsBlock(line: string): boolean {
  return BULLET.test(line) || NUMBER.test(line) || /^#{1,6}\s/.test(line) || line.trimStart().startsWith('```')
}

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((part, i) => {
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) {
      return <code key={i} className="rounded-sm bg-paper px-1 font-mono text-[0.9em]">{part.slice(1, -1)}</code>
    }
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>
    }
    return part
  })
}
