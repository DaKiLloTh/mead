import { parseBlocks, parseInline, type Block, type ListItem } from '../lib/chatMarkdown'
import ExternalLink from './ExternalLink'

function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((part, i) =>
        part.type === 'code' ? (
          <code key={i} className="font-mono text-[0.9em] bg-base-300/60 rounded px-1">
            {part.text}
          </code>
        ) : part.type === 'bold' ? (
          <strong key={i}>{part.text}</strong>
        ) : part.type === 'link' ? (
          <ExternalLink key={i} href={part.href} className="link link-primary break-all">
            {part.text}
          </ExternalLink>
        ) : (
          <span key={i}>{part.text}</span>
        )
      )}
    </>
  )
}

const alignClass = { left: 'text-left', center: 'text-center', right: 'text-right' } as const

function Items({ items }: { items: ListItem[] }) {
  return (
    <>
      {items.map((it, n) => (
        <li key={n}>
          <Inline text={it.text} />
          {it.sub.length > 0 && <Blocks blocks={it.sub} nested />}
        </li>
      ))}
    </>
  )
}

function Blocks({ blocks, nested = false }: { blocks: Block[]; nested?: boolean }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'h':
            return b.level <= 2 ? (
              <h3 key={i} className="text-base font-bold pt-1">
                <Inline text={b.text} />
              </h3>
            ) : (
              <h4 key={i} className="text-sm font-semibold pt-1">
                <Inline text={b.text} />
              </h4>
            )
          case 'p':
            return (
              <p key={i}>
                <Inline text={b.text} />
              </p>
            )
          case 'code':
            return (
              <pre key={i} className="bg-base-300/60 rounded-box p-2 text-xs font-mono whitespace-pre-wrap break-all">
                {b.text}
              </pre>
            )
          case 'hr':
            return <hr key={i} className="border-base-300" />
          case 'ul':
            return (
              <ul key={i} className={`list-disc pl-5 space-y-0.5 ${nested ? 'mt-0.5' : ''}`}>
                <Items items={b.items} />
              </ul>
            )
          case 'ol':
            return (
              <ol key={i} start={b.start} className={`list-decimal pl-5 space-y-0.5 ${nested ? 'mt-0.5' : ''}`}>
                <Items items={b.items} />
              </ol>
            )
          case 'table':
            return (
              <div key={i} className="overflow-x-auto">
                <table className="table table-xs">
                  <thead>
                    <tr>
                      {b.head.map((h, n) => (
                        <th key={n} className={b.align[n] ? alignClass[b.align[n]!] : ''}>
                          <Inline text={h} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((c, n) => (
                          <td key={n} className={b.align[n] ? alignClass[b.align[n]!] : ''}>
                            <Inline text={c} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
        }
      })}
    </>
  )
}

/**
 * A reply as markdown: headings, paragraphs, fenced code, nested lists, tables, `code`, **bold** and
 * http(s) links. It is all drawn as text nodes, so nothing the assistant writes can become HTML or an image.
 * A link opens in the browser.
 */
export default function ChatMarkdown({ text }: { text: string }) {
  return (
    <div className="space-y-2 text-sm leading-relaxed break-words select-text">
      <Blocks blocks={parseBlocks(text)} />
    </div>
  )
}
