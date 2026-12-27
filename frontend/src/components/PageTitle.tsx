import type { ComponentChildren } from 'preact'
import { useCapabilities } from '../context/CapabilitiesSignal'

interface Props {
  children: ComponentChildren
  className?: string
}

/**
 * A page's heading (30/33 bold, tight tracking). The window's toolbar already shows it on macOS, so there
 * it's kept for screen readers only.
 */
export default function PageTitle({ children, className = '' }: Props) {
  const { hasNativeToolbar } = useCapabilities()
  return (
    <h1
      className={
        hasNativeToolbar
          ? 'sr-only'
          : `text-[30px] leading-[33px] font-bold tracking-[-0.025em] mb-1 ${className}`.trim()
      }
    >
      {children}
    </h1>
  )
}
