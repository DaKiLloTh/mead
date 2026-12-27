/** Turns a collection name from Go ("Systems & Rust") into a translation key part ("systemsRust"). */
export function collectionKey(name: string): string {
  const words = name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  return words.map((w, i) => (i === 0 ? w : w[0].toUpperCase() + w.slice(1))).join('')
}
