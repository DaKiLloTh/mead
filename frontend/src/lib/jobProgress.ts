import type { TFunction } from 'i18next'
import { formatBytes } from './format'

/** Where a running job is, read by the backend from what brew printed (internal/jobs/progress.go). */
export interface JobProgress {
  /** What brew is doing. Empty until it printed a line mead understands. */
  step?: string
  package?: string
  /** The count in an upgrade of several, such as 3 of 12. */
  index?: number
  total?: number
  /** 0 to 100, or -1 when brew printed no percentage. */
  percent: number
  /** Bytes a second, when brew's progress meter said. */
  speed?: number
}

// Spelled out so the unused-string check still sees each key.
const stepKeys: Record<string, string> = {
  fetching: 'jobProgress.steps.fetching',
  downloading: 'jobProgress.steps.downloading',
  pouring: 'jobProgress.steps.pouring',
  installing: 'jobProgress.steps.installing',
  upgrading: 'jobProgress.steps.upgrading',
  moving: 'jobProgress.steps.moving',
  linking: 'jobProgress.steps.linking',
  postinstall: 'jobProgress.steps.postinstall',
  building: 'jobProgress.steps.building',
  cleaning: 'jobProgress.steps.cleaning',
  uninstalling: 'jobProgress.steps.uninstalling',
}

/** The step in words, or an empty string for a step this build doesn't know (the strip then hides). */
export function stepLabel(t: TFunction, p: JobProgress | undefined): string {
  const key = p?.step ? stepKeys[p.step] : undefined
  return key ? t(key) : ''
}

/** "m:ss" or "h:mm:ss". */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** The parts of the strip, each already translated. Empty when the job has no known step. */
export function progressParts(t: TFunction, p: JobProgress | undefined, elapsedMs: number | undefined): string[] {
  const step = stepLabel(t, p)
  if (!p || !step) return []
  const parts = [step]
  if (p.package) parts.push(p.package)
  if (p.total && p.index) parts.push(t('jobProgress.counter', { index: p.index, total: p.total }))
  if (p.percent >= 0) parts.push(t('jobProgress.percent', { percent: p.percent }))
  if (p.speed && p.speed > 0) parts.push(t('jobProgress.speed', { speed: formatBytes(p.speed) }))
  if (elapsedMs !== undefined) parts.push(t('jobProgress.elapsed', { time: clock(elapsedMs) }))
  return parts
}
