import type { ComponentChildren } from 'preact'

interface Props {
  /** The accessible name: what the text is ("Dependency tree"). Needed so a screen reader can say what it landed on. */
  label: string
  children: ComponentChildren
  /** Tailwind classes for the size and spacing (max-h-72, mt-2). */
  className?: string
  /** Keep long lines whole and scroll sideways (the default). Off wraps them. */
  nowrap?: boolean
}

/**
 * A box of command output or text to copy. It scrolls when a line or the whole text is too long, so it
 * takes focus (`tabindex="0"`, so the arrow keys scroll it) and is a named region, as axe's
 * scrollable-region-focusable asks. Use this and not a bare `<pre class="mockup-code">`.
 */
export default function CodeBox({ label, children, className = '', nowrap = true }: Props) {
  return (
    <pre
      className={`mockup-code text-xs overflow-x-auto ${className}`.trim()}
      tabIndex={0}
      role="region"
      aria-label={label}
    >
      <code className={`${nowrap ? 'whitespace-pre ' : ''}px-4`}>{children}</code>
    </pre>
  )
}
