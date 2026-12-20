#!/usr/bin/env node
// Captures the app screenshots mead-site embeds (dashboard, installed,
// search, security, plus the EXTRA_VIEWS below), in both light and dark,
// against a real `wails dev` instance.
//
// Why against `wails dev` and not a static mock: `wails.json`'s
// `frontend:dev:serverUrl: "auto"` makes Wails also serve the exact same
// frontend at a plain http:// URL (default http://localhost:34115) while
// `wails dev` is running, wired to the real running Go backend over the same
// websocket-based runtime a packaged app uses -- opening that URL in an
// ordinary browser is, for every purpose that matters here, the real app
// talking to the real (or CI runner's) Homebrew install. This is the same
// technique used to capture the screenshots already in mead-site by hand
// (see issue #109); this script only automates driving the browser.
//
// Usage: node capture.mjs <serverUrl> <outDir>
//   serverUrl  the wails dev bridge, e.g. http://localhost:34115
//   outDir     where to write the PNGs (converted to .webp separately --
//              see screenshots.yml, since Playwright itself can't write webp)

import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'

const [, , serverUrl, outDir] = process.argv
if (!serverUrl || !outDir) {
  console.error('usage: node capture.mjs <serverUrl> <outDir>')
  process.exit(2)
}

const VIEWPORT = { width: 1600, height: 1000 } // matches the existing screenshots in mead-site/assets/screenshots

// Extra views for the site's feature pages: sidebar label, page heading,
// file name, and an optional step that gets the view past its empty state.
const EXTRA_VIEWS = [
  { label: 'Updates', heading: 'Updates', file: 'updates' },
  { label: 'Collections', heading: 'Collections', file: 'collections' },
  {
    label: 'Adopt Apps',
    heading: 'Adopt Existing Apps',
    file: 'adopt',
    prepare: async (page) => {
      await page.getByRole('button', { name: /Scan/ }).click()
      await page.waitForTimeout(15_000)
    },
  },
  {
    label: 'Maintenance',
    heading: 'Maintenance',
    file: 'maintenance',
    // The Cleanup tab lists the largest installed packages.
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Cleanup' }).click()
      await page.waitForSelector('table tbody tr td', { timeout: 30_000 })
    },
  },
]

async function clickNavItem(page, label) {
  // Sidebar items are <a> tags with plain text, not routed URLs (App.tsx
  // keeps the current view in useState) -- clicking by visible text is how a
  // person would navigate, and is what actually exists to click.
  await page.getByRole('listitem').filter({ hasText: label }).locator('a').click()
}

async function shoot(page, path) {
  // A settle beat after any click/scan: signals data as "loaded" (a
  // fetch resolving, a table appearing) rather than the CSS transition on
  // it finishing, and a fixed pause is simpler than chasing every view's
  // own transition duration for a one-off capture script.
  await page.waitForTimeout(400)
  await page.screenshot({ path })
}

async function captureTheme(browser, theme, outDir) {
  const suffix = theme === 'light' ? '-light' : ''
  const context = await browser.newContext({ viewport: VIEWPORT, colorScheme: theme })
  const page = await context.newPage()

  await page.goto(serverUrl, { waitUntil: 'networkidle' })
  // Dashboard is the default view on load (App.tsx: useState<ViewKey>('dashboard')).
  // Wait for its real stats, not just the static heading, which is on screen
  // immediately while SystemInfo is still loading.
  await page.getByText('Formulae installed').waitFor({ timeout: 30_000 })
  // Services and the cache size load last, and show a dash until they do.
  await page
    .waitForFunction(() => !/^\u2013$/m.test(document.querySelector('.space-y-4').innerText), null, { timeout: 60_000 })
    .catch(() => console.warn('dashboard: still loading, capturing it as it is'))
  await shoot(page, `${outDir}/dashboard${suffix}.png`)

  await clickNavItem(page, 'Installed')
  // Row content, not just the empty-table shell, so the screenshot shows real
  // packages rather than a loading state.
  await page.waitForSelector('table tbody tr td', { timeout: 30_000 })
  await shoot(page, `${outDir}/installed${suffix}.png`)

  await clickNavItem(page, 'Search')
  await page.getByPlaceholder(/./).first().fill('wget')
  // Search debounces and dedupes out-of-order responses (see Search.tsx); give
  // it room to settle on a real result rather than an in-flight state.
  await page.waitForSelector('text=/wget/i', { timeout: 30_000 })
  await shoot(page, `${outDir}/search${suffix}.png`)

  await clickNavItem(page, 'Security')
  // Shows the results. If the scan is slow or fails, the page is still worth
  // having as it is.
  await page.getByRole('button', { name: 'Scan installed formulae' }).click()
  await page
    .getByText(/Scanned \d+ formulae/)
    .waitFor({ timeout: 180_000 })
    .catch(() => console.warn('security: no scan results, capturing the page without them'))
  await shoot(page, `${outDir}/security${suffix}.png`)

  // The site's feature pages show these too. Each waits for the view's own
  // heading, then gives its data a few seconds to load, and a view that
  // fails is skipped with a warning so the four core screenshots above still
  // ship.
  for (const { label, heading, file, prepare } of EXTRA_VIEWS) {
    try {
      await clickNavItem(page, label)
      await page.getByRole('heading', { level: 1, name: heading }).waitFor({ timeout: 15_000 })
      await page.waitForTimeout(3_000)
      if (prepare) await prepare(page)
      await shoot(page, `${outDir}/${file}${suffix}.png`)
    } catch (err) {
      console.warn(`skipping ${label} (${theme}): ${err.message}`)
    }
  }

  await context.close()
}

async function main() {
  await mkdir(outDir, { recursive: true })
  const browser = await chromium.launch()
  try {
    for (const theme of ['dark', 'light']) {
      console.log(`capturing ${theme}...`)
      await captureTheme(browser, theme, outDir)
    }
  } finally {
    await browser.close()
  }
  console.log(`wrote screenshots to ${outDir}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
