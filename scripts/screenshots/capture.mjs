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
// Every capture names something only that view shows, in the state it should be in, and checks it before each shot.
// The script carries on after a failure so one run reports everything, then exits non-zero if any expected image
// is missing. A picture of what was on screen is left in <outDir>/failed/ for each one that failed.
//
// Usage: node capture.mjs <serverUrl> <outDir>
//   serverUrl  where mead is served, e.g. http://localhost:8080. It must run on this machine: the project-setup
//              shot makes a folder here for the server to read.
//   outDir     where to write the PNGs (converted to .webp separately --
//              see screenshots.yml, since Playwright itself can't write webp)
//
// The assistant and Settings > Meadow shots need the test assistant (see screenshots.yml and README.md).

import { chromium } from 'playwright'
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const [, , serverUrl, outDir] = process.argv
const repoRoot = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '')
if (!serverUrl || !outDir) {
  console.error('usage: node capture.mjs <serverUrl> <outDir>')
  process.exit(2)
}

const VIEWPORT = { width: 1600, height: 1000 } // matches the existing screenshots in mead-site/assets/screenshots
// Both are shot from the same page state, so the pair on the site always shows the same thing.
const THEMES = ['dark', 'light']

// The views for the site: file name, sidebar label, page heading, and `ready`, which gets the view into the state
// worth showing and returns a check. The check is run again before every shot. `optional` views only exist on some
// Macs: when `optional` says this isn't one of them they are skipped, and any other failure still counts.
const VIEWS = [
  {
    file: 'dashboard',
    label: 'Dashboard',
    heading: 'Dashboard',
    ready: async (page) => {
      // Wait for its real stats, not just the static heading, which is on screen while SystemInfo is still loading.
      await page.getByText('Formulae installed').waitFor({ timeout: 30_000 })
      // Services and the cache size load last, and show a dash until they do.
      await page.waitForFunction(() => !/^\u2013$/m.test(document.querySelector('.space-y-4').innerText), null, {
        timeout: 60_000,
      })
      return () => visible(page.getByText('Formulae installed'))
    },
  },
  {
    file: 'installed',
    label: 'Installed',
    heading: 'Installed',
    // Real rows, not the empty table shell. The workflow installs more than this.
    ready: (page) => hasRows(page, 5),
  },
  {
    file: 'search',
    label: 'Search',
    heading: 'Search',
    ready: async (page) => {
      await searchFor(page, 'wget')
      return () => visible(page.getByText('Internet file retriever').first())
    },
  },
  {
    // The Try it panel, opened and left alone: pressing Run would run brew exec.
    file: 'try-it',
    label: 'Search',
    heading: 'Search',
    ready: async (page) => {
      await searchFor(page, 'wget')
      await page.getByRole('button', { name: 'Try it' }).first().click()
      const dialog = page.getByRole('dialog', { name: /^Try / })
      await dialog.getByText(/brew exec/).waitFor({ timeout: 30_000 })
      return () => visible(dialog.getByText(/brew exec/))
    },
    after: async (page) => {
      await page.keyboard.press('Escape')
      await page.getByRole('dialog', { name: /^Try / }).waitFor({ state: 'hidden' })
    },
  },
  {
    file: 'security',
    label: 'Security',
    heading: 'Security',
    ready: async (page) => {
      await page.getByRole('button', { name: 'Scan installed formulae' }).click()
      const result = page.getByText(/Scanned \d+ formulae/)
      await result.waitFor({ timeout: 180_000 })
      return () => visible(result)
    },
  },
  {
    file: 'updates',
    label: 'Updates',
    heading: 'Updates',
    // The runner image always has something out of date.
    ready: (page) => hasRows(page, 1),
  },
  {
    file: 'discover',
    label: 'Discover',
    heading: 'Discover',
    // The cards only exist once the list has loaded.
    ready: async (page) => {
      await page.getByText('Loading', { exact: false }).first().waitFor({ state: 'hidden', timeout: 60_000 })
      const card = page.locator('main button, main a').filter({ hasText: /Install|Installed/ }).first()
      await card.waitFor({ timeout: 60_000 })
      return () => visible(card)
    },
  },
  {
    file: 'collections',
    label: 'Collections',
    heading: 'Collections',
    ready: async (page) => {
      const install = page.locator('main').getByRole('button', { name: 'Install all' }).first()
      await install.waitFor({ timeout: 30_000 })
      return () => visible(install)
    },
  },
  {
    file: 'adopt',
    label: 'Adopt apps',
    heading: 'Adopt apps',
    // The workflow leaves a few hand-installed apps to find.
    ready: async (page) => {
      await page.locator('main').getByRole('button', { name: /Scan/ }).click()
      const adopt = page.locator('main').getByRole('button', { name: 'Adopt', exact: true }).first()
      await adopt.waitFor({ timeout: 90_000 })
      return () => visible(adopt)
    },
  },
  {
    file: 'maintenance',
    label: 'Maintenance',
    heading: 'Maintenance',
    // The Cleanup tab opens on the cleanup suggestions, then lists the largest installed packages.
    ready: async (page) => {
      await page.getByRole('tab', { name: 'Cleanup' }).click()
      return hasRows(page, 1)
    },
  },
  {
    file: 'trust',
    label: 'Security',
    heading: 'Security',
    // The Trust tab lists what Homebrew trusts and the taps it is ignoring. It only reads.
    ready: async (page) => {
      await page.getByRole('tab', { name: 'Trust' }).click()
      const list = page.getByRole('heading', { name: /^Trusted \([1-9]\d*\)$|Waiting for your decision/ }).first()
      await list.waitFor({ timeout: 30_000 })
      return () => visible(list)
    },
  },
  {
    file: 'setup-checks',
    label: 'Maintenance',
    heading: 'Maintenance',
    // Doctor tab: the setup checks sit below the doctor. They read the account, the prefix, the PATH and the shell.
    ready: async (page) => {
      const region = page.getByRole('region', { name: 'Setup checks' })
      const done = region.getByText(/Fine or skipped \(\d+\)/)
      await done.waitFor({ timeout: 60_000 })
      const again = region.getByRole('button', { name: 'Check again' })
      await again.waitFor({ timeout: 60_000 })
      await region.scrollIntoViewIfNeeded()
      return () => visible(again)
    },
  },
  {
    // nodenv, pyenv and rbenv linked to Homebrew's versions. The card only exists on a Mac that has one of them.
    file: 'version-managers',
    label: 'Maintenance',
    heading: 'Maintenance',
    optional: (page) => appears(page.locator('[data-guide="maintenance-version-managers"]')),
    ready: async (page) => {
      const card = page.locator('[data-guide="maintenance-version-managers"]')
      await card.scrollIntoViewIfNeeded()
      return () => visible(card)
    },
  },
  {
    // Moving an Intel Homebrew in /usr/local to Apple Silicon, with the plan open. Only Macs that still have one
    // show it (set MEAD_INTEL_PREFIX to a folder with a Cellar to try it).
    file: 'intel-homebrew-move',
    label: 'Maintenance',
    heading: 'Maintenance',
    optional: (page) => appears(page.locator('[data-guide="maintenance-arm-move"]')),
    ready: async (page) => {
      const card = page.locator('[data-guide="maintenance-arm-move"]')
      await card.getByRole('button', { name: 'Plan the move' }).click()
      const plan = card.getByText('Brewfile of what it has')
      await plan.waitFor({ timeout: 30_000 })
      await card.scrollIntoViewIfNeeded()
      return () => visible(plan)
    },
  },
  {
    // Dated snapshots of what is installed: the list with two snapshots in it, never the empty state.
    file: 'snapshots',
    label: 'Maintenance',
    heading: 'Maintenance',
    ready: async (page) => {
      await prepareSnapshots(page)
      return () => visible(page.getByText(/[1-9]\d* added/).first())
    },
  },
  {
    // The older snapshot compared with now, with the comparison open under the list.
    file: 'snapshots-compare',
    label: 'Maintenance',
    heading: 'Maintenance',
    ready: async (page) => {
      await prepareSnapshots(page)
      await page.getByRole('button', { name: /^Compare the snapshot from/ }).last().click()
      const comparison = page.getByRole('region', { name: /compared with now$/ })
      await comparison.getByText(/Since this snapshot/).waitFor({ timeout: 60_000 })
      await comparison.scrollIntoViewIfNeeded()
      return () => visible(comparison.getByText(/Added since this snapshot/))
    },
  },
  {
    file: 'duplicates',
    label: 'Maintenance',
    heading: 'Maintenance',
    // What is installed twice on the machine taking the shots: the list, or the line saying nothing is.
    ready: async (page) => {
      await page.getByRole('tab', { name: 'Duplicates' }).click()
      const answer = page.getByText(/Nothing is installed twice|Duplicates found/).first()
      await answer.waitFor({ timeout: 60_000 })
      return () => visible(answer)
    },
  },
  {
    file: 'move-to-new-mac',
    label: 'Maintenance',
    heading: 'Maintenance',
    // The export lists what a bundle for a new Mac holds, with counts from this Mac.
    ready: async (page) => {
      await page.getByRole('tab', { name: 'Move to a new Mac' }).click()
      const counts = page.getByText('Packages with tags')
      await counts.waitFor({ timeout: 30_000 })
      return () => visible(counts)
    },
  },
  {
    file: 'settings',
    label: 'Settings',
    heading: 'Settings',
    ready: async (page) => {
      await page.getByRole('tab', { name: 'General', exact: true }).click()
      const card = page.locator('main').getByText('Appearance', { exact: true })
      await card.waitFor({ timeout: 15_000 })
      return () => visible(card)
    },
  },
]

// What the Snapshots shots show instead of the real data folder, which on the CI runner is under /Users/runner.
const SNAPSHOT_FOLDER_SHOWN = '~/Library/Application Support/mead/snapshots'

// Gets Maintenance > Snapshots to a list of two snapshots. The server is shared by both themes, so the second theme
// finds the two the first one took. Taking a snapshot only reads Homebrew and writes into mead's own data folder.
// Two snapshots of an unchanged Mac would both say "No changes", so the older one is rewritten as it would look
// had two packages been added since: its date moves back two days and two packages leave its package list. This
// edits files in the throwaway data folder the server was started with, and nothing else.
async function prepareSnapshots(page) {
  await page.getByRole('tab', { name: 'Snapshots' }).click()
  const take = page.getByRole('button', { name: 'Take snapshot' })
  await take.waitFor({ timeout: 30_000 })
  const rows = page.locator('tbody tr')
  await page.getByRole('heading', { name: 'Snapshots', exact: true }).waitFor()
  await page.waitForTimeout(1_000)
  const fresh = (await rows.count()) < 2
  while ((await rows.count()) < 2) {
    const before = await rows.count()
    await take.click()
    await page.waitForFunction((n) => document.querySelectorAll('tbody tr').length > n, before, { timeout: 120_000 })
  }
  if (fresh) {
    const folder = await page.locator('span.font-mono.break-all').first().innerText()
    await ageOlderSnapshot(folder)
    await page.reload({ waitUntil: 'networkidle' })
    await clickNavItem(page, 'Maintenance')
    await page.getByRole('tab', { name: 'Snapshots' }).click()
    await page.locator('tbody tr').nth(1).waitFor({ timeout: 30_000 })
  }
  // Applied by shoot() along with the other paths.
  replacements.set(await page.locator('span.font-mono.break-all').first().innerText(), SNAPSHOT_FOLDER_SHOWN)
}

async function ageOlderSnapshot(folder) {
  const ids = (await readdir(folder)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort()
  if (ids.length < 2) throw new Error('fewer than two snapshots on disk')
  const id = ids[0]
  const file = `${folder}/${id}.json`
  const data = JSON.parse(await readFile(file, 'utf8'))
  data.taken = new Date(Date.parse(data.taken) - 2 * 24 * 3600 * 1000).toISOString()
  const brewfile = `${folder}/${id}.Brewfile`
  const text = await readFile(brewfile, 'utf8')
  // Only packages the Brewfile lists by name, so the list and the comparison agree on what is new.
  const listed = (p) => text.split('\n').some((l) => l.startsWith(`brew "${p.name}"`))
  const gone = new Set(data.pkgs.filter((p) => !p.cask && listed(p)).slice(-2).map((p) => p.name))
  data.pkgs = data.pkgs.filter((p) => !gone.has(p.name))
  await writeFile(file, JSON.stringify(data))
  const lines = text.split('\n').filter((l) => ![...gone].some((n) => l.startsWith(`brew "${n}"`)))
  await writeFile(brewfile, lines.join('\n'))
  // The newer one records what changed since the older one.
  const newer = `${folder}/${ids[ids.length - 1]}.json`
  const next = JSON.parse(await readFile(newer, 'utf8'))
  next.change = { first: false, added: gone.size, removed: 0, updated: 0 }
  await writeFile(newer, JSON.stringify(next))
}

async function clickNavItem(page, label) {
  // Sidebar items are buttons with plain text, not routed URLs (App.tsx
  // keeps the current view in a signal) -- clicking by visible text is how a
  // person would navigate, and is what actually exists to click.
  await page.getByRole('listitem').filter({ hasText: label }).getByRole('button').click()
}

// Throws unless the element is on screen now.
async function visible(locator) {
  await locator.waitFor({ state: 'visible', timeout: 5_000 })
}

async function appears(locator) {
  return locator.waitFor({ timeout: 15_000 }).then(
    () => true,
    () => false
  )
}

async function hasRows(page, min) {
  const enough = (n) => document.querySelectorAll('main table tbody tr:has(td)').length >= n
  await page.waitForFunction(enough, min, { timeout: 60_000 })
  return async () => {
    if (!(await page.evaluate(enough, min))) throw new Error(`fewer than ${min} table rows`)
  }
}

async function searchFor(page, text) {
  await page.getByPlaceholder(/./).first().fill(text)
  // Search debounces and drops out-of-order responses (see Search.tsx); wait for a real result.
  await page.locator('main').getByText(text, { exact: true }).first().waitFor({ timeout: 30_000 })
}

// The words the app shows while it is still working something out.
const STILL_LOADING =
  'Loading|Checking(…| vulnerabilities)|Working( it)? out|Working…|Scanning…|Looking (up sizes|for duplicates)'

// Text to rewrite before a shot, so a temporary or runner folder never shows.
const replacements = new Map()
const written = new Set()
const failures = []

// Takes the dark and the light shot of what is on screen. `check` runs before each.
async function shoot(page, file, check, themes = THEMES) {
  for (const theme of themes) {
    const name = `${file}${theme === 'light' ? '-light' : ''}`
    await page.emulateMedia({ colorScheme: theme })
    // A settle beat after any click or theme change, for the CSS transition on it.
    await page.waitForTimeout(400)
    // Never capture a view that is still loading: a spinner, a skeleton, or words saying that it is.
    await page
      .waitForFunction(
        (words) =>
          !document.querySelector('.loading-spinner, .skeleton') && !new RegExp(words).test(document.body.innerText),
        STILL_LOADING,
        { timeout: 60_000 }
      )
      .catch(() => {
        throw new Error('still loading')
      })
    await check()
    // Runner paths (/Users/runner/...) never show: any home folder reads as ~.
    const wrong = await page.evaluate((pairs) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        let text = n.nodeValue
        for (const [from, to] of pairs) text = text.replaceAll(from, to)
        text = text.replace(/\/(?:Users|home)\/[^/\s]+/g, '~')
        if (text !== n.nodeValue) n.nodeValue = text
      }
      const error = [...document.querySelectorAll('[role=alert]')].find((el) => el.getClientRects().length)
      if (error) return `an error is showing: ${error.innerText.replace(/\s+/g, ' ')}`
      const shown = [document.body.innerText, ...[...document.querySelectorAll('input, textarea')].map((el) => el.value)]
      const path = shown.join('\n').match(/(?:\/Users\/|\/home\/runner|\/var\/folders\/)\S*/)
      return path ? `a private path is showing: ${path[0]}` : ''
    }, [...replacements])
    if (wrong) throw new Error(wrong)
    await page.screenshot({ path: `${outDir}/${name}.png` })
    written.add(name)
  }
}

// Runs one capture. A failure is noted and the run carries on, so one run reports every broken view.
async function capture(page, file, run) {
  // CAPTURE_ONLY=snapshots (a file name) checks one view without the rest of the run.
  const only = process.env.CAPTURE_ONLY
  if (only && !file.startsWith(only)) return
  console.log(`capturing ${file}...`)
  try {
    await run()
  } catch (err) {
    failures.push(`${file}: ${err.message.split('\n')[0]}`)
    console.error(`FAILED ${file}: ${err.message}`)
    await page.screenshot({ path: `${outDir}/failed/${file}.png` }).catch(() => {})
    // Close whatever is open, so the next view can be reached.
    await page.keyboard.press('Escape').catch(() => {})
  }
}

async function openView(page, label, heading) {
  await clickNavItem(page, label)
  await page.getByRole('heading', { level: 1, name: heading }).waitFor({ timeout: 15_000 })
}

// The first-run checklist opens once when the setup checks find something (the runner always has something).
// It is captured in dark only, and closed so it doesn't cover the views.
async function firstRunChecklist(page) {
  const checklist = page.getByRole('dialog', { name: 'A quick look at your Homebrew setup' })
  await capture(page, 'setup-checklist', async () => {
    await checklist.waitFor({ timeout: 30_000 })
    await shoot(page, 'setup-checklist', () => visible(checklist.getByRole('button', { name: 'Check again' })), ['dark'])
  })
  if (await checklist.waitFor({ timeout: 8_000 }).then(() => true, () => false)) {
    await page.keyboard.press('Escape')
    await checklist.waitFor({ state: 'hidden' })
  }
}

// Turns Meadow on with the test assistant and adds two example house rules. It runs after the other views, so they
// show mead as it comes, with Meadow off.
async function turnOnMeadow(page) {
  await openView(page, 'Settings', 'Settings')
  await page.getByRole('tab', { name: 'Meadow', exact: true }).click()
  const sw = page.getByRole('checkbox', { name: 'Turn on Meadow', exact: true })
  await sw.waitFor({ timeout: 15_000 })
  await page.waitForTimeout(1_000)
  if (await sw.isDisabled()) throw new Error('no assistant program found (see MEAD_ASSISTANT_DIRS in README.md)')
  if (!(await sw.isChecked())) await sw.click()
  const rules = page.getByTestId('house-rule')
  const suggestion = page.getByTestId('house-rules-suggestions').getByRole('button').first()
  await suggestion.or(rules.nth(1)).first().waitFor({ timeout: 15_000 })
  while ((await rules.count()) < 2) {
    const before = await rules.count()
    await suggestion.click()
    await rules.nth(before).waitFor({ timeout: 15_000 })
  }
  return async () => {
    if (!(await sw.isChecked())) throw new Error('Meadow is off')
    if ((await rules.count()) !== 2) throw new Error(`expected 2 house rules, found ${await rules.count()}`)
    const agent = await page.getByLabel('Assistant', { exact: true }).locator('option:checked').innerText()
    if (!agent.includes('Claude')) throw new Error(`the assistant is "${agent}"`)
    await visible(rules.first())
  }
}

async function openPanel(page) {
  const box = page.getByLabel('Message to Meadow')
  if (await box.isVisible()) return
  await openView(page, 'Dashboard', 'Dashboard')
  await page.getByRole('button', { name: 'Chat with Meadow' }).click()
  await box.waitFor({ timeout: 15_000 })
}

async function ask(page, text) {
  const box = page.getByLabel('Message to Meadow')
  await box.fill(text)
  // Send stays off until the assistant has started, and Enter before that does nothing.
  await page.waitForSelector('[data-guide=assistant-send]:not([disabled])', { timeout: 30_000 })
  await box.press('Enter')
}

async function finishedAnswer(page, words) {
  await page.getByText(words, { exact: false }).first().waitFor({ timeout: 30_000 })
  await page.getByTestId('chat-busy').waitFor({ state: 'hidden', timeout: 30_000 })
}

// A made-up project for the setup card, with tools the runner doesn't have from Homebrew. Returns its folder.
async function exampleProject() {
  const dir = `${await realpath(await mkdtemp(`${tmpdir()}/mead-shots-`))}/example-app`
  await mkdir(dir)
  // Two tools, so the whole card fits the panel with its sizes and Install button.
  await writeFile(`${dir}/.tool-versions`, 'nginx 1.27.3\nredis 7.4.1\n')
  await writeFile(`${dir}/Makefile`, 'ping:\n\tredis-cli ping\n')
  replacements.set(dir, '~/Code/example-app')
  return dir
}

// The chat panel. The workflow builds the test agent (internal/assistant/testdata/fakeagent) as claude-agent-acp and
// starts the server with MEAD_ASSISTANT_DIRS set to its folder, so no real agent is ever started, and in screenshot
// mode (FAKEAGENT_SCREENSHOT) it answers like a real one. Nothing here changes the Mac: it only reads.
async function captureMeadow(page) {
  await capture(page, 'settings-meadow', async () => {
    const check = await turnOnMeadow(page)
    await shoot(page, 'settings-meadow', check)
  })

  await capture(page, 'assistant', async () => {
    await openPanel(page)
    await page.waitForSelector('[data-testid=chat-empty], [data-testid=chat-tool]', { timeout: 30_000 })
    await page.waitForTimeout(2_000) // the empty state shows until the saved conversation has loaded
    // A conversation the server already has (a second run against it) is shown as it is.
    if (await page.getByTestId('chat-empty').count()) await ask(page, 'What do I need to work with PDFs?')
    await finishedAnswer(page, 'start with qpdf')
    await shoot(page, 'assistant', () => visible(page.getByText('start with qpdf', { exact: false }).first()))
  })

  // Meadow pointing at a control: the cursor flies from the panel to the Maintenance item and rings it.
  // The test agent calls ui_point, which only shows the cursor; nothing is clicked.
  await capture(page, 'assistant-pointing', async () => {
    await openPanel(page)
    await ask(page, 'How do I clean up old versions?')
    await page.getByTestId('guide-ring').waitFor({ timeout: 30_000 })
    await finishedAnswer(page, 'I have marked it in the sidebar')
    await page.waitForTimeout(800)
    // The cursor goes away by itself after a few seconds, so both shots are checked for it.
    await shoot(page, 'assistant-pointing', () => visible(page.getByTestId('guide-ring')))
  })

  // Setting up a project: the card reads a folder's own files (read only, nothing is installed).
  // The folder chooser is native, so the path is typed.
  await capture(page, 'assistant-project', async () => {
    const folder = await exampleProject()
    try {
      await openPanel(page)
      await page.getByTestId('guide-ring').waitFor({ state: 'hidden', timeout: 20_000 })
      await page.locator('[data-guide=assistant-project]').click()
      const card = page.getByTestId('project-card')
      await card.getByLabel("Or type the folder's path").fill(folder)
      await card.getByRole('button', { name: 'Scan', exact: true }).click()
      const totals = card.getByTestId('project-totals')
      await totals.waitFor({ timeout: 120_000 })
      // The panel keeps the newest message in view; the card is above the conversation.
      const panel = page.getByRole('region', { name: 'Conversation' })
      await panel.evaluate((el) => (el.scrollTop = 0))
      const install = card.locator('[data-guide=project-install]')
      await shoot(page, 'assistant-project', async () => {
        if ((await card.getByTestId('project-tool').count()) !== 2) throw new Error('the card does not list both tools')
        if (!(await install.isEnabled())) throw new Error('nothing is ticked to install')
        const view = await panel.boundingBox()
        const title = await card.locator('h3').boundingBox()
        const button = await install.boundingBox()
        const sums = await totals.boundingBox()
        if (!view || !title || !button || !sums || title.y < view.y || button.y + button.height > view.y + view.height)
          throw new Error('the project card does not fit in the panel')
      })
    } finally {
      await rm(folder.slice(0, -'/example-app'.length), { recursive: true, force: true })
    }
  })
}

// Every image a full run must produce. The optional views are left out.
function expected() {
  const pairs = [...VIEWS.filter((v) => !v.optional).map((v) => v.file)].concat(
    'settings-meadow',
    'assistant',
    'assistant-pointing',
    'assistant-project'
  )
  return ['setup-checklist', ...pairs.flatMap((file) => [file, `${file}-light`])]
}

async function main() {
  await mkdir(`${outDir}/failed`, { recursive: true })
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: VIEWPORT, colorScheme: 'dark' })
    const page = await context.newPage()
    await page.goto(serverUrl, { waitUntil: 'networkidle' })
    await firstRunChecklist(page)

    for (const view of VIEWS) {
      await capture(page, view.file, async () => {
        await openView(page, view.label, view.heading)
        if (view.optional && !(await view.optional(page))) {
          console.log(`${view.file}: not on this Mac, skipped`)
          return
        }
        const check = await view.ready(page)
        await shoot(page, view.file, check)
        await view.after?.(page)
      })
    }

    await captureMeadow(page)
  } finally {
    await browser.close()
  }

  if (!process.env.CAPTURE_ONLY) {
    for (const name of expected()) {
      if (!written.has(name) && !failures.some((f) => f.startsWith(`${name.replace(/-light$/, '')}:`)))
        failures.push(`${name}: no image was written`)
    }
  }
  if (failures.length) {
    console.error(`\n${failures.length} capture(s) failed:\n  ${failures.join('\n  ')}`)
    process.exit(1)
  }
  console.log(`wrote ${written.size} screenshots to ${outDir}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
