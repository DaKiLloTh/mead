import type { Preview } from '@storybook/preact-vite'
import '../src/style.css'
import { initI18n } from '../src/i18n'
import { setUpBackend } from './mocks/backend'
import { installBackend } from './mocks/wails'
import { defaultGoMocks } from './mocks/wailsApi'

// Any component that calls api.* (see src/lib/api.ts) ends up calling Go
// through the Wails runtime, which has nothing to talk to here. Installed once,
// globally, so every story gets a working (fake) backend. A story can replace
// it with its own.
installBackend(defaultGoMocks)

// Real i18next initialization (not mocked, unlike the context providers in
// mocks/) -- translated copy is exactly the kind of thing worth seeing for
// real while developing/reviewing a component, and initI18n() has no
// Wails dependency (it falls back to browser-based language detection when
// the Go backend's systemLocale() call isn't available, exactly this
// case). A Storybook loader runs once before each story renders, so every
// story can assume i18next is ready without needing its own boilerplate.
const preview: Preview = {
  beforeEach: ({ parameters }) => {
    if (parameters.backend) setUpBackend(parameters.backend)
  },
  loaders: [async () => ({ i18nReady: await initI18n() })],
}

export default preview
