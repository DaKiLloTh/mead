// Deterministic "pick a colour for this package name" logic behind the
// coloured monogram fallback tile -- shown for formulae (which never have an
// .app/icon at all) and for any cask whose real icon extraction failed for
// any reason. Pure and framework-independent so it's unit-testable without
// rendering anything (see monogram.test.ts): the same name always produces
// the same tile, so a package's colour doesn't flicker across renders,
// views, or app restarts.

// A small fixed palette of hex background/foreground pairs, rather than a
// computed HSL hue, so contrast against the letter is guaranteed by
// construction instead of merely likely for an arbitrary hue. Every pair
// reaches 4.5:1 (WCAG AA), which monogram.test.ts checks.
const PALETTE: { bg: string; fg: string }[] = [
  { bg: '#b91c1c', fg: '#ffffff' }, // red
  { bg: '#c2410c', fg: '#ffffff' }, // orange
  { bg: '#eab308', fg: '#1c1917' }, // yellow
  { bg: '#15803d', fg: '#ffffff' }, // green
  { bg: '#0f766e', fg: '#ffffff' }, // teal
  { bg: '#0e7490', fg: '#ffffff' }, // cyan
  { bg: '#1d4ed8', fg: '#ffffff' }, // blue
  { bg: '#6d28d9', fg: '#ffffff' }, // violet
  { bg: '#a21caf', fg: '#ffffff' }, // fuchsia
  { bg: '#be185d', fg: '#ffffff' }, // pink
]

/**
 * A small, fast, deterministic string hash (djb2 variant). Not
 * cryptographic -- just needs to spread different names across the palette
 * reasonably evenly and consistently.
 */
function hashString(s: string): number {
  let hash = 5381
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 33) ^ s.charCodeAt(i)
  }
  return hash >>> 0
}

export interface Monogram {
  letter: string
  bg: string
  fg: string
}

/** Deterministic colored-monogram spec (letter + color pair) for a package name. */
export function monogramFor(name: string): Monogram {
  const trimmed = name.trim()
  const letter = (trimmed.charAt(0) || '?').toUpperCase()
  const swatch = PALETTE[hashString(trimmed.toLowerCase()) % PALETTE.length]
  return { letter, bg: swatch.bg, fg: swatch.fg }
}
