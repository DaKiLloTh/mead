/**
 * What a mead:// link asks for, as Go sends it (see internal/deeplink). Go has
 * already checked the link. This reads the command again and refuses anything
 * that isn't one, since the menu bar sends commands on the same channel.
 */
export type LinkAction =
  | { kind: 'updates' }
  | { kind: 'search'; query: string }
  | { kind: 'package' | 'install'; name: string; type: 'formula' | 'cask' | '' }

const PREFIX = 'link:'
// No "/": a tap-qualified name would make Homebrew add that tap.
const NAME = /^[A-Za-z0-9][A-Za-z0-9@_.+-]*$/

export function parseLinkCommand(id: string): LinkAction | null {
  if (!id.startsWith(PREFIX)) return null
  const rest = id.slice(PREFIX.length)
  if (rest === 'updates') return { kind: 'updates' }
  if (rest.startsWith('search:')) {
    const query = rest.slice('search:'.length)
    // Search text that starts with "-" could be read as an option by brew.
    if (query.trim().startsWith('-')) return null
    return { kind: 'search', query }
  }
  const [kind, type, ...nameParts] = rest.split(':')
  const name = nameParts.join(':')
  if (kind !== 'package' && kind !== 'install') return null
  if (type !== '' && type !== 'formula' && type !== 'cask') return null
  if (!NAME.test(name) || name.includes('..')) return null
  return { kind, name, type }
}

interface Known {
  name: string
  isCask: boolean
}

/**
 * Works out whether a link means the formula or the cask. A link that says
 * wins. Otherwise an installed package of that name does, then a formula,
 * then a cask.
 */
export async function resolveLinkTarget(
  action: { name: string; type: 'formula' | 'cask' | '' },
  installed: Known[],
  lookup: (name: string, isCask: boolean) => Promise<unknown>
): Promise<Known> {
  const { name, type } = action
  if (type) return { name, isCask: type === 'cask' }
  const have = installed.find((p) => p.name === name)
  if (have) return { name, isCask: have.isCask }
  try {
    await lookup(name, false)
    return { name, isCask: false }
  } catch {
    return { name, isCask: true }
  }
}

/**
 * "security:<name>", sent when a notification about a new vulnerability is
 * clicked: open Security on that package. Anything else, including a
 * tap-qualified name, gives null.
 */
export function parseSecurityCommand(id: string): string | null {
  const prefix = 'security:'
  if (!id.startsWith(prefix)) return null
  const name = id.slice(prefix.length)
  return NAME.test(name) && !name.includes('..') ? name : null
}
