import { bodyRows, GRID, runs, wingRows, type PixelPose } from '../lib/pixelBee'

interface Props {
  pose?: PixelPose
  /** Screen pixels per art pixel. Whole numbers keep the edges crisp. */
  scale?: number
  /** Gives the bee an accessible name (role="img"). Without it the bee is decorative and hidden from assistive tech. */
  label?: string
  className?: string
}

const draw = (rows: string[]) =>
  runs(rows).map((r) => <rect key={`${r.x},${r.y}`} class={`px-${r.c}`} x={r.x} y={r.y} width={r.w} height="1" />)

/**
 * The assistant's avatar: the mead bee as 8-bit pixel art. idle flaps its wings, busy flaps faster and
 * bobs, grumpy is still with its wings down (errors and refusals). prefers-reduced-motion leaves the
 * still frame (style.css). One per view, in the panel header or empty state, never per message.
 */
export default function PixelBee({ pose = 'idle', scale = 3, label, className = '' }: Props) {
  const a11y = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true as const }
  const size = GRID * Math.max(1, Math.round(scale))
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${GRID} ${GRID}`}
      width={size}
      height={size}
      class={`pixel-bee pixel-bee-${pose} shrink-0 ${className}`.trim()}
      data-pose={pose}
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
