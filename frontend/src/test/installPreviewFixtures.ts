import type { InstallPreview, InstallPreviewItem } from '../lib/api'

const bytes = (n: number, human: string, source = "Homebrew's bottle manifest") => ({
  known: true,
  bytes: n,
  human,
  source,
})
const unknown = (reason: string) => ({ known: false, bytes: 0, reason })

/** A formula from homebrew/core with a bottle: the usual case. */
export function previewItem(name: string, overrides: Partial<InstallPreviewItem> = {}): InstallPreviewItem {
  return {
    name,
    fullName: name,
    isCask: false,
    version: '1.0',
    requested: true,
    tap: 'homebrew/core',
    trust: { state: 'official' },
    build: 'bottle',
    download: bytes(324658, '324.7 KB'),
    disk: bytes(903193, '903.2 KB'),
    attestation: { state: 'published' },
    needsAdmin: false,
    vulns: { state: 'checked', open: 0, patched: 0 },
    ...overrides,
  }
}

/** zbar and the one dependency it's missing, all sized. */
export function fakeInstallPreview(overrides: Partial<InstallPreview> = {}): InstallPreview {
  return {
    items: [
      previewItem('zbar', { version: '0.23.95' }),
      previewItem('liblqr', {
        version: '0.4.3',
        requested: false,
        download: bytes(66595, '66.6 KB'),
        disk: bytes(308904, '308.9 KB'),
      }),
    ],
    download: { bytes: 391253, human: '391.3 KB', known: 2, unknown: 0 },
    onDisk: { bytes: 1212097, human: '1.2 MB', known: 2, unknown: 0 },
    ...overrides,
  }
}

/** An app: its download is sized, what it takes on disk isn't published, and it asks for a password. */
export function fakeCaskPreview(): InstallPreview {
  return {
    items: [
      previewItem('zoom', {
        isCask: true,
        tap: 'homebrew/cask',
        version: '7.3.0',
        build: 'download',
        download: bytes(169394130, '169.4 MB', "the download's header"),
        disk: unknown("Homebrew doesn't publish how much space a cask takes once installed"),
        attestation: { state: 'unknown', reason: 'casks come with no build attestation' },
        needsAdmin: true,
        adminReason: 'pkg',
        vulns: { state: 'unknown', open: 0, patched: 0, reason: 'brew vulns checks formulae only' },
      }),
    ],
    download: { bytes: 169394130, human: '169.4 MB', known: 1, unknown: 0 },
    onDisk: { known: 0, unknown: 1, bytes: 0 },
  }
}

/** A formula that builds from source, from a tap that isn't trusted, with a vulnerability. */
export function fakeRiskyPreview(): InstallPreview {
  return {
    items: [
      previewItem('tool', {
        fullName: 'someone/tap/tool',
        tap: 'someone/tap',
        trust: { state: 'untrusted' },
        build: 'source',
        buildReason: 'Homebrew has no bottle for this Mac (arm64_tahoe), so it builds from source',
        download: unknown("it's built from source, and mead doesn't measure source downloads"),
        disk: unknown("it's built from source, so its size isn't published"),
        attestation: { state: 'unknown', reason: "there's no bottle to attest" },
        vulns: { state: 'checked', open: 2, patched: 1, highest: 'high', ids: ['CVE-2026-1', 'CVE-2026-2'] },
      }),
    ],
    download: { bytes: 0, known: 0, unknown: 1 },
    onDisk: { bytes: 0, known: 0, unknown: 1 },
  }
}
