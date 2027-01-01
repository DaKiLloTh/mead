import type { DuplicateGroup, DuplicateItem } from './api'

/** How many places the copies of a group are: used to say "N copies". */
export function copyCount(group: DuplicateGroup): number {
  return group.items.length
}

/** The folder an app copy is in, such as "/Applications". */
export function folderOf(path: string): string {
  const cut = path.lastIndexOf('/')
  return cut > 0 ? path.slice(0, cut) : path
}

/** Why a group is a duplicate: the translation key and what to fill in. */
export function reasonOf(group: DuplicateGroup): { key: string; values: Record<string, string> } {
  const names = group.items.map(labelOf)
  switch (group.kind) {
    case 'two-taps':
      return {
        key: 'duplicates.reasonTwoTaps',
        values: { name: group.name, taps: group.items.map((i) => i.tap).join(', ') },
      }
    case 'formula-and-cask':
      return group.commands.length > 0
        ? { key: 'duplicates.reasonCommand', values: { name: group.name, commands: group.commands.join(', ') } }
        : { key: 'duplicates.reasonSameName', values: { name: group.name } }
    case 'manual-copy':
      return {
        key: 'duplicates.reasonManualCopy',
        values: {
          name: group.name,
          folders: [...new Set(group.items.filter((i) => i.kind === 'app').map((i) => folderOf(i.path)))].join(', '),
        },
      }
    default:
      return { key: 'duplicates.reasonVersioned', values: { names: names.join(', ') } }
  }
}

/** Whether copy `index` can be kept by removing the others. */
export function canKeep(group: DuplicateGroup, index: number): boolean {
  return group.items.every((it, i) => i === index || it.removable)
}

/** What keeping copy `index` removes: every other copy. */
export function removedBy(group: DuplicateGroup, index: number): DuplicateItem[] {
  return group.items.filter((_, i) => i !== index)
}

/** The packages among some copies, as uninstall targets. A cask's app data is never removed. */
export function packagesToUninstall(items: DuplicateItem[]) {
  return items
    .filter((i) => i.kind === 'formula' || i.kind === 'cask')
    .map((i) => ({ name: packageName(i), isCask: i.kind === 'cask', zap: false }))
}

/** The app copies among some copies, which go to the Trash. */
export function appsToTrash(items: DuplicateItem[]): DuplicateItem[] {
  return items.filter((i) => i.kind === 'app')
}

/** How many groups there are, which is the count the Dashboard shows. */
export function duplicateCount(groups: DuplicateGroup[] | null): number | null {
  return groups === null ? null : groups.length
}

/** The name Homebrew knows a package by: a cask's token, or a formula's full name with its tap. */
function packageName(item: DuplicateItem): string {
  return item.kind === 'cask' ? item.name : item.fullName || item.name
}

/** What a copy is called in a list: a package's name, or an app's file name. */
export function labelOf(item: DuplicateItem): string {
  return item.kind === 'app' ? item.name : packageName(item)
}
