import type { ComponentChildren, VNode } from 'preact'
import Bee, { Honeycomb, type BeePose } from './Bee'

interface Props {
  icon?: (p: { className?: string }) => VNode
  children: ComponentChildren
  /**
   * Which bee sits above the message: smirk by default, smug for the "everything is up to date"
   * moment. Pass false for a plain message (the icon shows instead).
   */
  pose?: BeePose | false
  /** Bee width in px. */
  beeSize?: number
}

/**
 * Centered "nothing here" message shown when a view's list is empty, with the mead bee on a faint
 * honeycomb patch above it. The honeycomb only sits behind the bee, never behind the text.
 */
export default function EmptyState({ icon: Icon, children, pose = 'smirk', beeSize = 88 }: Props) {
  return (
    <div className="text-center text-(--text-muted) py-16">
      {pose ? (
        <div
          className="relative mx-auto mb-3 grid place-items-center"
          style={{ width: beeSize * 2, height: beeSize * 1.5 }}
        >
          <Honeycomb className="absolute inset-0" />
          <Bee pose={pose} size={beeSize} className="relative" />
        </div>
      ) : (
        Icon && <Icon className="size-8 mx-auto mb-2 opacity-40" />
      )}
      {children}
    </div>
  )
}
