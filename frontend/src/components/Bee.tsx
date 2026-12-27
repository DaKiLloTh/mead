import { useId } from 'preact/hooks'

export type BeePose = 'smirk' | 'smug' | 'annoyed' | 'guard' | 'buzz' | 'hero'

export const BEE_POSES: BeePose[] = ['smirk', 'smug', 'annoyed', 'guard', 'buzz', 'hero']

interface Props {
  pose?: BeePose
  /** Rendered width in px; the height keeps the 160:170 ratio. */
  size?: number
  /** Gives the bee an accessible name (role="img"). Without it the bee is decorative and hidden from assistive tech. */
  label?: string
  className?: string
}

// Features on the gold body use dark amber. Parts that sit on the page use var(--bee-edge) (style.css),
// which holds 3:1 against the page in both themes.
const INK = '#2A1A06'
const EDGE = 'var(--bee-edge, #2A1A06)'
const BODY_TOP = '#FFD36B'
const BODY_BOTTOM = '#F5B83A'

const BODY_TILT: Record<BeePose, number> = { smirk: 0, smug: 0, annoyed: -5, guard: 0, buzz: -14, hero: 0 }

/**
 * The mead bee: cute but mean. Decorative by default (aria-hidden); pass `label` to expose it as an
 * image. Only `buzz` and `hero` move, and prefers-reduced-motion leaves the still frame (style.css).
 * Use at most one per view, never in tables, confirmation dialogs or the job console.
 */
export default function Bee({ pose = 'smirk', size = 96, label, className = '' }: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const grad = `bee-g-${uid}`
  const clip = `bee-c-${uid}`
  const a11y = label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true as const }
  const brow = (x: number, left: boolean) => {
    // Eyelid shapes per pose: smug is half-closed and flat, the rest are narrowed and slanted.
    if (pose === 'smug') {
      return (
        <>
          <path d={`M${x} 70 L${x + 26} 70 L${x + 26} 85 L${x} 85 Z`} fill={BODY_BOTTOM} />
          <path d={`M${x + 2} 85 L${x + 24} 85`} stroke={INK} stroke-width="3.5" stroke-linecap="round" />
        </>
      )
    }
    const d = left
      ? `M${x} 70 L${x + 26} 70 L${x + 26} 84 L${x} 78 Z`
      : `M${x} 70 L${x + 26} 70 L${x + 26} 78 L${x} 84 Z`
    const line = left ? `M${x + 1} 77 L${x + 25} 84` : `M${x + 1} 84 L${x + 25} 77`
    return (
      <>
        <path d={d} fill={BODY_BOTTOM} />
        <path d={line} stroke={INK} stroke-width="3.5" stroke-linecap="round" />
      </>
    )
  }
  const eye = (cx: number, px: number, hx: number) => (
    <>
      <ellipse cx={cx} cy="88" rx="9.5" ry="9" fill="#fff" stroke={INK} stroke-width="2" />
      <circle cx={px} cy="90" r="4.6" fill={INK} />
      <circle cx={hx} cy="88.4" r="1.4" fill="#fff" />
    </>
  )
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 160 170"
      width={size}
      height={Math.round((size * 170) / 160)}
      class={`bee bee-${pose} shrink-0 overflow-visible ${className}`.trim()}
      data-pose={pose}
      {...a11y}
    >
      <defs>
        <radialGradient id={grad} cx=".35" cy=".3" r=".9">
          <stop offset="0" stop-color={BODY_TOP} />
          <stop offset="1" stop-color={BODY_BOTTOM} />
        </radialGradient>
        <clipPath id={clip}>
          <circle cx="80" cy="92" r="44" />
        </clipPath>
      </defs>
      <g class="bee-all" transform={`rotate(${BODY_TILT[pose]} 80 92)`}>
        <path
          d="M64 52 Q56 30 62 22 M96 52 Q104 30 98 22"
          fill="none"
          stroke={EDGE}
          stroke-width="3"
          stroke-linecap="round"
        />
        <circle cx="62" cy="21" r="4" fill={EDGE} />
        <circle cx="98" cy="21" r="4" fill={EDGE} />
        <g class="bee-wings">
          <ellipse
            cx="50"
            cy="52"
            rx="19"
            ry="30"
            transform="rotate(-28 50 52)"
            fill="#E8F6FA"
            fill-opacity=".85"
            stroke={EDGE}
            stroke-width="2.5"
          />
          <ellipse
            cx="110"
            cy="52"
            rx="19"
            ry="30"
            transform="rotate(28 110 52)"
            fill="#E8F6FA"
            fill-opacity=".85"
            stroke={EDGE}
            stroke-width="2.5"
          />
        </g>
        <path d="M72 132 L88 132 L80 156 Z" fill={EDGE} stroke={EDGE} stroke-width="3" stroke-linejoin="round" />
        <circle cx="80" cy="92" r="44" fill={`url(#${grad})`} />
        <g clip-path={`url(#${clip})`}>
          <rect x="30" y="118" width="100" height="9" fill={INK} />
          <rect x="30" y="134" width="100" height="9" fill={INK} />
        </g>
        <circle cx="80" cy="92" r="44" fill="none" stroke={EDGE} stroke-width="3" />
        <ellipse cx="50" cy="104" rx="7" ry="4.5" fill="#F0764A" fill-opacity=".45" />
        <ellipse cx="110" cy="104" rx="7" ry="4.5" fill="#F0764A" fill-opacity=".45" />
        {eye(62, 63.5, 62.1)}
        {brow(49, true)}
        {eye(98, 96.5, 95.1)}
        {brow(85, false)}
        {pose === 'smug' && (
          <>
            <path d="M64 108 Q80 120 98 106" fill="none" stroke={INK} stroke-width="3.5" stroke-linecap="round" />
            <path d="M98 106 l4 -5" stroke={INK} stroke-width="3.5" stroke-linecap="round" />
            <path d="M126 128 q-8 14 0 18 q8 -4 0 -18z" fill={BODY_TOP} stroke={EDGE} stroke-width="2.5" />
          </>
        )}
        {(pose === 'smirk' || pose === 'buzz' || pose === 'hero') && (
          <>
            <path d="M66 110 Q82 117 97 104" fill="none" stroke={INK} stroke-width="3.5" stroke-linecap="round" />
            <path d="M97 104 l4 -4" stroke={INK} stroke-width="3.5" stroke-linecap="round" />
          </>
        )}
        {pose === 'annoyed' && (
          <>
            <path
              d="M68 114 Q74 108 80 113 T92 112"
              fill="none"
              stroke={INK}
              stroke-width="3.5"
              stroke-linecap="round"
            />
            <g stroke={EDGE} stroke-width="3" stroke-linecap="round" fill="none" opacity=".8">
              <path d="M20 70 q-6 -8 2 -14" />
              <path d="M140 70 q6 -8 -2 -14" />
              <path d="M26 92 q-8 -2 -8 -10" />
            </g>
          </>
        )}
        {pose === 'guard' && (
          <>
            <path d="M68 111 L94 111" stroke={INK} stroke-width="3.5" stroke-linecap="round" />
            <g transform="translate(104 98)">
              <path
                d="M0 0 L26 0 L26 22 Q26 38 13 44 Q0 38 0 22 Z"
                fill="#2B7F8C"
                stroke={EDGE}
                stroke-width="3"
                stroke-linejoin="round"
              />
              <path d="M13 10 L13 34 M6 20 L20 20" stroke="#fff" stroke-width="3" stroke-linecap="round" />
            </g>
          </>
        )}
        {pose === 'buzz' && (
          <g stroke={EDGE} stroke-width="3" stroke-linecap="round" opacity=".55">
            <path d="M8 100 h20" />
            <path d="M2 116 h18" />
            <path d="M12 132 h14" />
          </g>
        )}
      </g>
    </svg>
  )
}

/**
 * Faint honeycomb patch that sits behind a bee in an empty state. Decorative, fades out toward the
 * edges, and is only ever placed behind the bee, never behind text.
 */
export function Honeycomb({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" data-testid="honeycomb" className={`honeycomb ${className}`.trim()} />
}
