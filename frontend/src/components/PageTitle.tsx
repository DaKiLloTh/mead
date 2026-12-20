import type { ComponentChildren } from 'preact'
import { useCapabilities } from '../context/CapabilitiesSignal'

interface Props {
  children: ComponentChildren
  className?: string
}

/**
 * A page's heading. The window's toolbar already shows it on macOS, so there
 * it's kept for screen readers only.
 */
export default function PageTitle({ children, className = '' }: Props) {
  const { hasNativeToolbar } = useCapabilities()
  return <h1 className={hasNativeToolbar ? 'sr-only' : `text-2xl font-bold ${className}`}>{children}</h1>
}
