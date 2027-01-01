import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin'
import { playwright } from '@vitest/browser-playwright'
import { defineConfig } from 'vitest/config'

const dirname = path.dirname(fileURLToPath(import.meta.url))

// Runs every story as a test in headless Chromium: it has to render without
// an error, and its play function has to pass. Separate from the unit tests
// in vite.config.ts so `npm test` needs no browser.
export default defineConfig({
  plugins: [storybookTest({ configDir: path.join(dirname, '.storybook') })],
  // react-i18next imports React. The app gets these
  // aliases from @preact/preset-vite, which can't be used alongside
  // Storybook's own Preact setup (see .storybook/main.ts).
  resolve: {
    alias: {
      'react/jsx-runtime': 'preact/jsx-runtime',
      'react-dom/test-utils': 'preact/test-utils',
      'react-dom': 'preact/compat',
      react: 'preact/compat',
    },
  },
  // Bundled up front, together. Left to find these mid-run, Vite bundles some
  // of them separately and the stories end up with two copies of Preact.
  optimizeDeps: {
    include: [
      'preact',
      'preact/hooks',
      'preact/compat',
      'preact/jsx-runtime',
      'preact/jsx-dev-runtime',
      'preact/test-utils',
      '@preact/signals',
      '@preact/signals/utils',
      'react-i18next',
      'i18next',
      'i18next-browser-languagedetector',
      'cytoscape',
    ],
  },
  test: {
    name: 'storybook',
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: 'chromium' }],
      commands: {
        // The themes follow the system, so a story that checks both has to set the browser's.
        // null puts the browser back. Later story files share the page, so a story must end with it.
        emulateColorScheme: async ({ page }, colorScheme: 'light' | 'dark' | null) => {
          // Reduced motion, so colours don't fade while they are being checked.
          await page.emulateMedia({ colorScheme, reducedMotion: colorScheme && 'reduce' })
        },
      },
    },
  },
})
