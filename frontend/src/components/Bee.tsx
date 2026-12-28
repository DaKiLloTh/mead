import PixelBee from './PixelBee'
import type { PixelPose } from '../lib/pixelBee'

export type BeePose = 'smirk' | 'smug' | 'annoyed' | 'guard' | 'buzz' | 'hero'

export const BEE_POSES: BeePose[] = ['smirk', 'smug', 'annoyed', 'guard', 'buzz', 'hero']

interface Props {
  pose?: BeePose
  /** Rendered width in px. It is rounded to a whole number of art pixels (16 px per pixel of scale is 16 by 16). */
  size?: number
  /** Gives the bee an accessible name (role="img"). Without it the bee is decorative and hidden from assistive tech. */
  label?: string
  className?: string
}

// Meadow has three faces: the smirk, the thinking look (loading) and the scowl (errors). The rest of
// the old poses are the smirk.
const FACE: Record<BeePose, PixelPose> = {
  smirk: 'idle',
  smug: 'idle',
  guard: 'idle',
  hero: 'idle',
  buzz: 'busy',
  annoyed: 'grumpy',
}

/**
 * Meadow, the one mark of mead, as a still 8-bit pixel bee (the same art as the chat avatar and the app
 * icon). Decorative by default (aria-hidden); pass `label` to expose it as an image. Never animated here.
 * Use at most one per view, never in tables, confirmation dialogs or the job console.
 */
export default function Bee({ pose = 'smirk', size = 96, label, className = '' }: Props) {
  return (
    <PixelBee
      still
      pose={FACE[pose]}
      tag={pose}
      scale={Math.max(1, Math.round(size / 16))}
      label={label}
      className={`bee bee-${pose} ${className}`.trim()}
    />
  )
}

/**
 * Faint honeycomb patch that sits behind a bee in an empty state. Decorative, fades out toward the
 * edges, and is only ever placed behind the bee, never behind text.
 */
export function Honeycomb({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" data-testid="honeycomb" className={`honeycomb ${className}`.trim()} />
}
