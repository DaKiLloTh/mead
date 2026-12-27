import type { ComponentChildren } from 'preact'
import Bee, { Honeycomb, type BeePose } from './Bee'

export type BannerTone = 'idle' | 'ok' | 'warn' | 'bad'

interface Props {
  tone?: BannerTone
  title: ComponentChildren
  children?: ComponentChildren
  /** Buttons shown under the text. */
  actions?: ComponentChildren
  /** The bee on the right. Leave it out where the view already has one. */
  pose?: BeePose
  beeSize?: number
}

const EDGE: Record<BannerTone, string> = {
  idle: 'border-l-(--text-primary)',
  ok: 'border-l-success',
  warn: 'border-l-warning',
  bad: 'border-l-error',
}
const FILL: Record<BannerTone, string> = {
  idle: 'bg-surface-hi',
  ok: 'bg-(--tint-success)',
  warn: 'bg-(--tint-primary)',
  bad: 'bg-(--tint-error)',
}
const TITLE: Record<BannerTone, string> = {
  idle: 'text-(--text-primary)',
  ok: 'text-success',
  warn: 'text-(--text-primary)',
  bad: 'text-error',
}

/**
 * A view's status banner: a raised card with a coloured edge, a headline, a line of text and the actions
 * that go with it, and optionally the bee. Colour is never the only signal: the headline always says it.
 */
export default function StatusBanner({ tone = 'idle', title, children, actions, pose, beeSize = 84 }: Props) {
  return (
    <section
      className={`relative overflow-hidden rounded-box border border-base-300 border-l-4 ${EDGE[tone]} ${FILL[tone]} shadow-card`}
    >
      <div className="flex items-center gap-6 p-5">
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className={`text-xl font-bold tracking-[-0.015em] ${TITLE[tone]}`}>{title}</h2>
          {children && <div className="text-sm text-(--text-muted)">{children}</div>}
          {actions && <div className="flex flex-wrap items-center gap-2 pt-1">{actions}</div>}
        </div>
        {pose && (
          <div
            className="relative hidden sm:grid shrink-0 place-items-center"
            style={{ width: beeSize * 1.6, height: beeSize * 1.3 }}
          >
            <Honeycomb className="absolute inset-0" />
            <Bee pose={pose} size={beeSize} className="relative" />
          </div>
        )}
      </div>
    </section>
  )
}
