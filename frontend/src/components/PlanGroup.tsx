import type { ComponentChildren } from 'preact'

/** One folded list of an install preview: a heading with a count, and the names under it. */
export default function PlanGroup({
  title,
  note,
  children,
}: {
  title: string
  note?: string
  children: ComponentChildren
}) {
  return (
    <details className="rounded-box border border-base-300 bg-base-200/40 px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">{title}</summary>
      {note && <p className="text-xs text-base-content/70 mt-2">{note}</p>}
      <ul className="mt-2 space-y-1 max-h-56 overflow-y-auto pr-1">{children}</ul>
    </details>
  )
}
