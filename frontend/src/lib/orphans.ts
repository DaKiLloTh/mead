const nameRe = /^[\w@.+-]+(\/[\w@.+-]+){0,2}$/

/** The formulae named in `brew autoremove --dry-run` output. Warnings can come before or after them. */
export function orphansIn(lines: string[]): string[] {
  const start = lines.findIndex((l) => l.includes('Would autoremove'))
  if (start < 0) return []
  return lines
    .slice(start + 1)
    .map((l) => l.trim())
    .filter((l) => nameRe.test(l))
}
