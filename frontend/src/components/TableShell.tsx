import type { ComponentChildren, VNode } from 'preact'

interface Props {
  colgroup?: VNode | (VNode | false | null)[]
  children: ComponentChildren
}

/**
 * The overflow/border/table-sizing wrapper shared by every package/app/
 * service table in the app (Installed, Updates, Maintenance x2, AppStore,
 * Services) -- found copy-pasted identically in all 6 during a repo review.
 * Row/column content stays with each view since those genuinely differ by
 * domain (BrewPackage vs MasApp vs Service); this only extracts the shell
 * that never did.
 *
 * The wrapper is a container (`@container`), so columns hide and stack by the
 * width this table actually has (narrowed by the Meadow panel), never by the
 * window width. Views use `@xl:`/`@3xl:` variants on cols and cells. Names
 * wrap instead of truncating, and `min-w-[26rem]` makes the table scroll
 * sideways rather than squeeze the name column to nothing.
 */
export default function TableShell({ colgroup, children }: Props) {
  return (
    <div className="@container overflow-x-auto rounded-box border border-base-300 bg-base-200 shadow-card">
      <table
        className={
          'table table-sm table-fixed min-w-[26rem] [&_thead]:bg-floor [&_thead_th]:text-[11px] [&_thead_th]:uppercase ' +
          '[&_thead_th]:tracking-[0.09em] [&_thead_th]:font-semibold [&_tbody_tr:hover]:bg-surface-hi'
        }
      >
        {colgroup && <colgroup>{colgroup}</colgroup>}
        {children}
      </table>
    </div>
  )
}
