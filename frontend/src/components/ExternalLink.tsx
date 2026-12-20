import type { ComponentChildren, TargetedMouseEvent } from 'preact'
import { BrowserOpenURL } from '../../wailsjs/runtime'

interface ExternalLinkProps {
  href: string
  className?: string
  title?: string
  'aria-label'?: string
  children: ComponentChildren
}

/**
 * Renders a link that opens `href` in the user's system browser via Wails'
 * BrowserOpenURL runtime call, instead of `target="_blank"` — which silently
 * no-ops inside the embedded webview (there's no real "open new tab").
 *
 * Takes className, title and aria-label like a plain <a>, so each call site can
 * keep its own styling.
 */
export default function ExternalLink({ href, children, ...rest }: ExternalLinkProps) {
  function handleClick(e: TargetedMouseEvent<HTMLAnchorElement>) {
    e.preventDefault()
    BrowserOpenURL(href)
  }

  return (
    <a href={href} onClick={handleClick} {...rest}>
      {children}
    </a>
  )
}
