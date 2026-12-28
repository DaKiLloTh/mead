#!/usr/bin/env node
// Captures the app screenshots mead-site embeds (dashboard, installed,
// search, security, the first-run setup checklist when it opens, plus the EXTRA_VIEWS below), in both light and dark,
// against the real app.
//
// `wails3 task serve` builds mead without its window and serves the same
// frontend over plain http, with the real Go backend and the machine's real
// Homebrew behind it. This script drives that in an ordinary browser.
//
// Start the server with MEAD_DRY_RUN=1 (`task serve` does, and so does
// screenshots.yml): the Adopt and Maintenance steps below click buttons that
// are read-only, but dry run makes sure a changed view can never alter this Mac.
//
// Usage: node capture.mjs <serverUrl> <outDir>
//   serverUrl  where mead is served, e.g. http://localhost:8080
//   outDir     where to write the PNGs (converted to .webp separately --
//              see screenshots.yml, since Playwright itself can't write webp)

import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const [, , serverUrl, outDir] = process.argv
const repoRoot = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '')
if (!serverUrl || !outDir) {
  console.error('usage: node capture.mjs <serverUrl> <outDir>')
  process.exit(2)
}

const VIEWPORT = { width: 1600, height: 1000 } // matches the existing screenshots in mead-site/assets/screenshots

// Extra views for the site's feature pages: sidebar label, page heading,
// file name, and an optional step that gets the view past its empty state.
const EXTRA_VIEWS = [
  { label: 'Updates', heading: 'Updates', file: 'updates' },
  { label: 'Discover', heading: 'Discover', file: 'discover' },
  { label: 'Collections', heading: 'Collections', file: 'collections' },
  {
    label: 'Adopt apps',
    heading: 'Adopt apps',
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
    // The Cleanup tab opens on the cleanup suggestions, then lists the largest installed packages.
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Cleanup' }).click()
      await page.waitForSelector('table tbody tr td', { timeout: 30_000 })
    },
  },
  {
    label: 'Security',
    heading: 'Security',
    file: 'trust',
    // The Trust tab lists what Homebrew trusts and the taps it is ignoring. It only reads.
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Trust' }).click()
      await page.getByRole('heading', { name: /^Trusted \(\d+\)$|Waiting for your decision/ }).first().waitFor({ timeout: 30_000 })
    },
  },
  {
    label: 'Maintenance',
    heading: 'Maintenance',
    file: 'setup-checks',
    // Doctor tab: the setup checks sit below the doctor. They read the account, the prefix, the PATH and the shell.
    prepare: async (page) => {
      const region = page.getByRole('region', { name: 'Setup checks' })
      await region.waitFor({ timeout: 30_000 })
      await region.getByRole('button', { name: 'Check again' }).waitFor({ timeout: 30_000 })
      await region.scrollIntoViewIfNeeded()
    },
  },
  {
    label: 'Maintenance',
    heading: 'Maintenance',
    file: 'version-managers',
    // nodenv, pyenv and rbenv linked to Homebrew's versions. The card only exists on a Mac that has one
    // of them, so on any other it is skipped with a warning.
    prepare: async (page) => {
      const card = page.locator('[data-guide="maintenance-version-managers"]')
      await card.waitFor({ timeout: 5_000 })
      await card.scrollIntoViewIfNeeded()
    },
  },
  {
    label: 'Maintenance',
    heading: 'Maintenance',
    file: 'intel-homebrew-move',
    // Moving an Intel Homebrew in /usr/local to Apple Silicon, with the plan open. Only Macs that still have
    // one show it (set MEAD_INTEL_PREFIX to a folder with a Cellar to try it), so it is skipped on the rest.
    prepare: async (page) => {
      const card = page.locator('[data-guide="maintenance-arm-move"]')
      await card.waitFor({ timeout: 5_000 })
      await card.getByRole('button', { name: 'Plan the move' }).click()
      await card.getByText('Brewfile of what it has').waitFor({ timeout: 30_000 })
      await card.scrollIntoViewIfNeeded()
    },
  },
  {
    label: 'Maintenance',
    heading: 'Maintenance',
    file: 'snapshots',
    // Dated snapshots of what is installed. The list is empty on a fresh Mac, so the shot shows the
    // settings and the empty state.
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Snapshots' }).click()
      await page.getByRole('button', { name: 'Take snapshot' }).waitFor({ timeout: 30_000 })
    },
  },
  {
    label: 'Maintenance',
    heading: 'Maintenance',
    file: 'move-to-new-mac',
    // The export lists what a bundle for a new Mac holds, with counts from this Mac.
    prepare: async (page) => {
      await page.getByRole('tab', { name: 'Move to a new Mac' }).click()
      await page.getByText('Packages with tags').waitFor({ timeout: 30_000 })
    },
  },
]

async function clickNavItem(page, label) {
  // Sidebar items are buttons with plain text, not routed URLs (App.tsx
  // keeps the current view in useState) -- clicking by visible text is how a
  // person would navigate, and is what actually exists to click.
  await page.getByRole('listitem').filter({ hasText: label }).getByRole('button').click()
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
  // The first-run checklist opens once when the setup checks find something. Close it so it doesn't cover the views.
  const checklist = page.getByRole('dialog', { name: 'A quick look at your Homebrew setup' })
  if (await checklist.waitFor({ timeout: 8_000 }).then(() => true, () => false)) {
    await shoot(page, `${outDir}/setup-checklist${suffix}.png`)
    await page.keyboard.press('Escape')
    await checklist.waitFor({ state: 'hidden' })
  }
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

  // The Try it panel, opened and left alone: pressing Run would run brew exec.
  await page.getByRole('button', { name: 'Try it' }).first().click()
  const tryDialog = page.getByRole('dialog', { name: /^Try / })
  await tryDialog.waitFor()
  await page.waitForTimeout(500) // the dialog fades in
  await shoot(page, `${outDir}/try-it${suffix}.png`)
  await page.keyboard.press('Escape')
  await tryDialog.waitFor({ state: 'hidden' })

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

  // The chat panel. It needs an assistant on the machine: the workflow builds the test agent
  // (internal/assistant/testdata/fakeagent) as claude-agent-acp and starts the server with MEAD_ASSISTANT_DIRS set to its folder,
  // so no real agent is ever started. In dry run without that variable nothing is detected. Without one the switch in
  // Settings stays off and this is skipped. Nothing here changes the Mac: it only asks to search.
  try {
    await clickNavItem(page, 'Settings')
    const sw = page.getByRole('checkbox', { name: 'Turn on Meadow', exact: true })
    await sw.waitFor({ timeout: 15_000 })
    await page.waitForTimeout(1_000)
    if (await sw.isDisabled()) throw new Error('no assistant program found')
    if (!(await sw.isChecked())) await sw.click()
    await clickNavItem(page, 'Dashboard')
    await page.getByRole('button', { name: 'Chat with Meadow' }).click()
    const box = page.getByLabel('Message to Meadow')
    // Send stays off until the assistant has started, and Enter before that does nothing.
    const ask = async (text) => {
      await box.fill(text)
      await page.waitForSelector('[data-guide=assistant-send]:not([disabled])', { timeout: 30_000 })
      await box.press('Enter')
    }
    // The second theme finds the conversation the first one started: the server keeps it.
    await page.waitForSelector('[data-testid=chat-empty], [data-testid=chat-tool]', { timeout: 30_000 })
    await page.waitForTimeout(2_000) // the empty state shows until the saved conversation has loaded
    if (await page.getByTestId('chat-empty').count()) {
      // The test agent runs in screenshot mode (FAKEAGENT_SCREENSHOT, see screenshots.yml). It answers this question in
      // sentences with a short list, after one real search that shows as a tool row.
      await ask('What do I need to work with PDFs?')
      await page.getByTestId('chat-tool').first().waitFor({ timeout: 30_000 })
      await page.waitForFunction(() => !document.querySelector('[data-testid=chat-busy]'), null, { timeout: 30_000 })
      await page.getByText('start with qpdf', { exact: false }).first().waitFor({ timeout: 30_000 })
    }
    await shoot(page, `${outDir}/assistant${suffix}.png`)
    // Meadow pointing at a control: the cursor flies from the panel to the Maintenance item and rings it.
    // The test agent calls ui_point, which only shows the cursor; nothing is clicked. The second theme finds the first
    // theme's conversation, so it asks a different question rather than repeating one.
    await ask(theme === 'dark' ? 'How do I clean up old versions?' : 'Where do I clean up cached downloads?')
    await page.getByTestId('guide-ring').waitFor({ timeout: 30_000 })
    await page.waitForTimeout(1_200)
    await shoot(page, `${outDir}/assistant-pointing${suffix}.png`)
    // Setting up a project: the card reads this repository's own files (read only, nothing is installed).
    // The folder chooser is native, so the path is typed.
    await page.getByRole('button', { name: /Set up a project/ }).click()
    await page.getByLabel("Or type the folder's path").fill(repoRoot)
    await page.getByRole('button', { name: 'Scan', exact: true }).click()
    await page.getByTestId('project-tool').first().waitFor({ timeout: 60_000 })
    await page.getByTestId('project-totals').waitFor({ timeout: 60_000 }).catch(() => {})
    await shoot(page, `${outDir}/assistant-project${suffix}.png`)
    await page.keyboard.press('Escape')
  } catch (err) {
    console.warn(`skipping the assistant panel (${theme}): ${err.message}`)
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
