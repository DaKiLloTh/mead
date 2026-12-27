import type { ComponentChildren } from 'preact'
import Bee from './Bee'

interface Props {
  children: ComponentChildren
  /** Show the buzzing bee next to the message. Turn off in dense places. */
  bee?: boolean
}

/**
 * The "spinner + loading message" row shown at the top of every view while
 * its first fetch is in flight. Found identically duplicated (modulo the
 * message) in 11 views. The bee buzzes in place of the spinner; under reduced motion it
 * holds still, so the spinner (which keeps turning slowly) stays alongside it.
 */
export default function LoadingRow({ children, bee = true }: Props) {
  return (
    <div className="flex items-center gap-2 text-base-content/60">
      {bee && <Bee pose="buzz" size={28} />}
      <span className="loading loading-spinner loading-sm" /> {children}
    </div>
  )
}
