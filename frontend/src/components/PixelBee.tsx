import { bodyRows, GRID, MUG, runs, wingRows, type PixelPose } from '../lib/pixelBee'

interface Props {
  pose?: PixelPose
  /** Screen pixels per art pixel. Whole numbers keep the edges crisp. */
  scale?: number
  /** Gives the bee an accessible name (role="img"). Without it the bee is decorative and hidden from assistive tech. */
  label?: string
  className?: string
  /** A single frame, wings raised, with no animation. For logos, empty states and anywhere that isn't the chat. */
  still?: boolean
  /** Overrides data-pose, for wrappers that name poses differently. */
  tag?: string
}

const draw = (rows: string[]) =>
  runs(rows).map((r) => <rect key={`${r.x},${r.y}`} class={`px-${r.c}`} x={r.x} y={r.y} width={r.w} height="1" />)

/**
 * Meadow as 8-bit pixel art. In the chat, idle flaps its wings, busy flaps faster and bobs, grumpy is
 * still with its wings down (errors and refusals). With `still` she is one frame and never moves, which
 * is how she appears everywhere else: the logo, empty states, banners. prefers-reduced-motion leaves
 * the still frame (style.css). One per view, never per message or table row.
 */
export default function PixelBee({ pose = 'idle', scale = 3, label, className = '', still = false, tag }: Props) {
  const a11y = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true as const }
  const size = GRID * Math.max(1, Math.round(scale))
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${GRID} ${GRID}`}
      width={size}
      height={size}
      class={`pixel-bee ${still && pose !== 'grumpy' ? 'pixel-bee-still' : `pixel-bee-${pose}`} shrink-0 ${className}`.trim()}
      data-pose={tag ?? pose}
      {...a11y}
    >
      <g class="px-all">
        <g class="px-wings-up">{draw(wingRows.up)}</g>
        <g class="px-wings-down">{draw(wingRows.down)}</g>
        {draw(bodyRows(pose))}
      </g>
    </svg>
  )
}

/** The mug of mead on the same grid and palette as Meadow: a prop for empty states and celebrations. */
export function PixelMug({ scale = 3, label, className = '' }: { scale?: number; label?: string; className?: string }) {
  const a11y = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true as const }
  const s = Math.max(1, Math.round(scale))
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${MUG[0].length} ${MUG.length}`}
      width={MUG[0].length * s}
      height={MUG.length * s}
      class={`pixel-bee pixel-mug shrink-0 ${className}`.trim()}
      {...a11y}
    >
      {draw(MUG)}
    </svg>
  )
}
