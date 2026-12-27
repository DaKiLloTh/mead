import type { ComponentChildren } from 'preact'

export type StatTone = 'default' | 'ok' | 'warn' | 'bad'

const VALUE: Record<StatTone, string> = {
  default: '',
  ok: 'text-success',
  warn: 'text-(--text-primary)',
  bad: 'text-error',
}

/** One large-numeral tile: an eyebrow label, the number and an optional hint. */
export default function SummaryStat({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: ComponentChildren
  value: ComponentChildren
  hint?: ComponentChildren
  tone?: StatTone
}) {
  return (
    <div className="rounded-box border border-base-300 bg-base-200 px-4 py-3 shadow-card">
      <div className="text-[11px] font-semibold uppercase tracking-[0.09em] text-(--text-muted)">{label}</div>
      <div className={`text-3xl font-bold tabular-nums leading-tight ${VALUE[tone]}`}>{value}</div>
      {hint && <div className="text-xs text-(--text-muted) truncate">{hint}</div>}
    </div>
  )
}
