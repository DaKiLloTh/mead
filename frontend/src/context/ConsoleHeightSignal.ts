import { signal } from '@preact/signals'

/**
 * Height in pixels of the job console as currently drawn, 0 while it isn't
 * shown. JobConsole writes it by measuring itself; Toasts reads it so they
 * stay clear of the console whatever its size or the text size.
 */
export const consoleHeightSignal = signal(0)
