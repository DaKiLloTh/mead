import type { TFunction } from 'i18next'
import type { FailExplanation as ApiExplanation } from './api'

/** The failures internal/failexplain knows. A test checks this list against the Go table. */
export const failKinds = [
  'untrustedTap',
  'appManagement',
  'groupLookup',
  'externalPrefix',
  'sandbox',
  'diskFull',
  'rateLimit',
  'checksum',
  'locked',
  'conflict',
  'appExists',
  'notFound',
  'offline',
  'buildTools',
  'alreadyInstalled',
] as const

export type FailKind = (typeof failKinds)[number]

/** What the card offers besides copying a command. */
export type FailAction = '' | 'openPrivacy' | 'openMaintenance' | 'openTrust' | 'openGitHubToken'

/** Go's reading of a failed job (internal/failexplain), with a kind the UI knows. */
export interface FailExplanation {
  kind: FailKind
  /** English, for Meadow. The app shows its own translation of the kind. */
  summary: string
  cause: string
  nextStep: string
  action?: FailAction
  /** A command to copy and run in Terminal. mead never runs it. */
  command?: string
  /** Running the same job again is a sensible next step. */
  retry?: boolean
  params?: Record<string, string>
  freeBytes?: number
}

/** The URL of Privacy & Security > App Management in System Settings. */
export const privacyUrl = 'x-apple.systempreferences:com.apple.preference.security?Privacy_AppBundles'

/** Takes what the backend returned, or null when its kind is one this build has no text for. */
export function readExplanation(x: ApiExplanation | null | undefined): FailExplanation | null {
  if (!x || !(failKinds as readonly string[]).includes(x.kind as string)) return null
  return {
    kind: x.kind as FailKind,
    summary: x.summary,
    cause: x.cause,
    nextStep: x.nextStep,
    action: (x.action ?? '') as FailAction,
    command: x.command || undefined,
    retry: x.retry || undefined,
    params: (x.params as Record<string, string> | undefined) ?? undefined,
    freeBytes: x.freeBytes || undefined,
  }
}

// Spelled out so the unused-string check still sees each key.
const textKeys = {
  untrustedTap: ['failExplain.untrustedTap.summary', 'failExplain.untrustedTap.cause', 'failExplain.untrustedTap.step'],
  appManagement: [
    'failExplain.appManagement.summary',
    'failExplain.appManagement.cause',
    'failExplain.appManagement.step',
  ],
  groupLookup: ['failExplain.groupLookup.summary', 'failExplain.groupLookup.cause', 'failExplain.groupLookup.step'],
  externalPrefix: [
    'failExplain.externalPrefix.summary',
    'failExplain.externalPrefix.cause',
    'failExplain.externalPrefix.step',
  ],
  sandbox: ['failExplain.sandbox.summary', 'failExplain.sandbox.cause', 'failExplain.sandbox.step'],
  diskFull: ['failExplain.diskFull.summary', 'failExplain.diskFull.cause', 'failExplain.diskFull.step'],
  rateLimit: ['failExplain.rateLimit.summary', 'failExplain.rateLimit.cause', 'failExplain.rateLimit.step'],
  checksum: ['failExplain.checksum.summary', 'failExplain.checksum.cause', 'failExplain.checksum.step'],
  locked: ['failExplain.locked.summary', 'failExplain.locked.cause', 'failExplain.locked.step'],
  conflict: ['failExplain.conflict.summary', 'failExplain.conflict.cause', 'failExplain.conflict.step'],
  appExists: ['failExplain.appExists.summary', 'failExplain.appExists.cause', 'failExplain.appExists.step'],
  notFound: ['failExplain.notFound.summary', 'failExplain.notFound.cause', 'failExplain.notFound.step'],
  offline: ['failExplain.offline.summary', 'failExplain.offline.cause', 'failExplain.offline.step'],
  buildTools: ['failExplain.buildTools.summary', 'failExplain.buildTools.cause', 'failExplain.buildTools.step'],
  alreadyInstalled: [
    'failExplain.alreadyInstalled.summary',
    'failExplain.alreadyInstalled.cause',
    'failExplain.alreadyInstalled.step',
  ],
} as const

/** The three translated sentences for an explanation. */
export function explainText(t: TFunction, x: FailExplanation): { summary: string; cause: string; step: string } {
  const [summary, cause, step] = textKeys[x.kind]
  const params = { name: x.params?.name ?? '', tap: x.params?.tap ?? '' }
  return { summary: t(summary, params), cause: t(cause, params), step: t(step, params) }
}
