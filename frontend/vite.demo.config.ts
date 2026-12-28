import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import preact from '@preact/preset-vite'
import tailwindcss from '@tailwindcss/vite'

// `npm run build:demo`: the real app with made-up data, as a static page for the website (docs/demo.md).
//  - @wailsio/runtime is swapped for src/demo/runtime.ts, so the bundle holds no transport to Go and
//    makes no request. demo.test.ts and the Playwright run check that on the built files.
//  - Only English is bundled, and the dark theme is always on.
//  - index.html (launcher.html) is a page with no app code: it holds the 1280x800 window (app.html) in an iframe and
//    scales that to fit. The app then sees a real 1280x800 viewport, so its media queries and vh units are right.
const dir = path.dirname(fileURLToPath(import.meta.url))

function demoPlugin(): Plugin {
  return {
    name: 'mead-demo',
    enforce: 'pre',
    // English only: the glob that finds every locale gets a single one.
    transform(code, id) {
      if (id.endsWith('/src/i18n/index.ts')) {
        return code.replace("'./locales/*/translation.json'", "'./locales/en/translation.json'")
      }
      // Dark, always: the app follows the system, and a visitor's system should not decide how the site's demo looks.
      if (id.endsWith('/src/style.css')) {
        return code.replaceAll('@media (prefers-color-scheme: dark)', '@media all')
      }
      return null
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const page = bundle['launcher.html']
        if (page) page.fileName = 'index.html'
      },
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [demoPlugin(), preact(), tailwindcss()],
  resolve: { alias: { '@wailsio/runtime': path.resolve(dir, 'src/demo/runtime.ts') } },
  build: {
    outDir: 'dist-demo',
    emptyOutDir: true,
    rollupOptions: { input: [path.resolve(dir, 'launcher.html'), path.resolve(dir, 'app.html')] },
    // The page is shown in a sandboxed iframe and has no use for a preload polyfill.
    modulePreload: false,
    chunkSizeWarningLimit: 600,
  },
})
