import { signal } from '@preact/signals'

/**
 * The package Security is showing alone, because a notification about a new
 * vulnerability in it was clicked. null shows everything.
 */
export const securityFocusSignal = signal<string | null>(null)
