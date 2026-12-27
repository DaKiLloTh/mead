import { parseBlocks, parseInline } from '../lib/assistantChat'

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
        ) : (
          <span key={i}>{part.text}</span>
        )
      )}
    </>
  )
}

/**
 * A reply as markdown-light: paragraphs, fenced code, lists, `code` and **bold**. It is all drawn as text
 * nodes, so nothing the assistant writes can become HTML, an image or a link.
 */
export default function ChatMarkdown({ text }: { text: string }) {
  return (
    <div className="space-y-2 text-sm leading-relaxed break-words select-text">
      {parseBlocks(text).map((b, i) =>
        b.type === 'p' ? (
          <p key={i}>
            <Inline text={b.text} />
          </p>
        ) : b.type === 'code' ? (
          <pre key={i} className="bg-base-300/60 rounded-box p-2 text-xs font-mono whitespace-pre-wrap break-all">
            {b.text}
          </pre>
        ) : b.type === 'ul' ? (
          <ul key={i} className="list-disc pl-5 space-y-0.5">
            {b.items.map((it, n) => (
              <li key={n}>
                <Inline text={it} />
              </li>
            ))}
          </ul>
        ) : (
          <ol key={i} className="list-decimal pl-5 space-y-0.5">
            {b.items.map((it, n) => (
              <li key={n}>
                <Inline text={it} />
              </li>
            ))}
          </ol>
        )
      )}
    </div>
  )
}
