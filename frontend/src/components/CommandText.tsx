import type { ComponentChildren } from 'preact'

// A command-line flag inside prose: --build-from-source, --cask, -v, or
// --with-foo=bar. It has to start a word, so "well-known" is left alone.
const flagRe = /(?<![\w-])(--?[A-Za-z][\w-]*(?:=[^\s,;)]+)?)/g

/**
 * Splits text into plain runs and flags. Odd entries are flags.
 */
export function splitFlags(text: string): string[] {
  return text.split(flagRe)
}

/**
 * Text that may name command-line flags. The flags are set in the mono font,
 * because the proportional font draws "--" as a single short dash and a single
 * dash is a different flag.
 */
export default function CommandText({ text }: { text: string }): ComponentChildren {
  const parts = splitFlags(text)
  if (parts.length === 1) return text
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <code key={i} className="font-mono text-[0.92em]">
            {part}
          </code>
        ) : (
          part
        )
      )}
    </>
  )
}
