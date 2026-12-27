// Homebrew mirrors, taken from each mirror's own help page (checked December
// 2026):
//   https://mirrors.tuna.tsinghua.edu.cn/help/homebrew/
//   https://mirrors.tuna.tsinghua.edu.cn/help/homebrew-bottles/
//   https://mirrors.ustc.edu.cn/help/brew.git.html
// Homebrew 4 and later read package data from the JSON API, so the mirrors
// don't ask for HOMEBREW_CORE_GIT_REMOTE any more and neither does mead.

export const BOTTLE_DOMAIN = 'HOMEBREW_BOTTLE_DOMAIN'
export const API_DOMAIN = 'HOMEBREW_API_DOMAIN'
export const BREW_GIT_REMOTE = 'HOMEBREW_BREW_GIT_REMOTE'
// Lowercase on purpose: bin/brew only loads these names from brew.env.
export const HTTPS_PROXY = 'https_proxy'
export const ALL_PROXY = 'all_proxy'

export const MIRROR_FIELDS = [BOTTLE_DOMAIN, API_DOMAIN, BREW_GIT_REMOTE] as const
export const PROXY_FIELDS = [HTTPS_PROXY, ALL_PROXY] as const
export const ALL_FIELDS = [...MIRROR_FIELDS, ...PROXY_FIELDS] as const

export interface MirrorPreset {
  id: string
  name: string
  values: Record<(typeof MIRROR_FIELDS)[number], string>
}

export const MIRROR_PRESETS: MirrorPreset[] = [
  {
    id: 'tuna',
    name: 'Tsinghua (TUNA)',
    values: {
      [BOTTLE_DOMAIN]: 'https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles',
      [API_DOMAIN]: 'https://mirrors.tuna.tsinghua.edu.cn/homebrew-bottles/api',
      [BREW_GIT_REMOTE]: 'https://mirrors.tuna.tsinghua.edu.cn/git/homebrew/brew.git',
    },
  },
  {
    id: 'ustc',
    name: 'USTC',
    values: {
      [BOTTLE_DOMAIN]: 'https://mirrors.ustc.edu.cn/homebrew-bottles',
      [API_DOMAIN]: 'https://mirrors.ustc.edu.cn/homebrew-bottles/api',
      [BREW_GIT_REMOTE]: 'https://mirrors.ustc.edu.cn/brew.git',
    },
  },
]

const UNSAFE = /[\s"'`$\\;&|<>()#?]/

/** Whether a mirror value is empty (Homebrew's default) or a plain https URL. */
export function mirrorError(value: string): boolean {
  return value !== '' && !isUrl(value, ['https:'])
}

/** Whether a proxy value is empty or an http, https or socks5 URL. */
export function proxyError(value: string): boolean {
  return value !== '' && !isUrl(value, ['http:', 'https:', 'socks5:', 'socks5h:'])
}

function isUrl(value: string, protocols: string[]): boolean {
  if (UNSAFE.test(value)) return false
  try {
    const u = new URL(value)
    return protocols.includes(u.protocol) && u.hostname !== ''
  } catch {
    return false
  }
}

/** The preset whose three values are exactly the ones given, if any. */
export function matchPreset(values: Record<string, string>): MirrorPreset | undefined {
  return MIRROR_PRESETS.find((p) => MIRROR_FIELDS.every((f) => values[f] === p.values[f]))
}
