import { vi } from 'vitest'

// The Wails runtime talks to the app as soon as it's imported, and there isn't
// one here. Calls to Go never answer; a test that needs one mocks lib/api.
vi.mock('@wailsio/runtime', () => ({
  Browser: { OpenURL: vi.fn() },
  Call: { ByID: () => new Promise(() => {}) },
  Events: { On: () => () => {} },
  Window: { IsFullscreen: async () => false },
}))
