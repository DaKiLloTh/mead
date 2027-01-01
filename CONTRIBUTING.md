# Contributing to mead

Thanks for helping. Bug reports, ideas, translations and code are all welcome.

## Reporting a bug or asking for a feature

[Open an issue](https://github.com/DaKiLloTh/mead/issues/new). For a bug, include:

- your mead version (`brew list --cask --versions mead` shows it) and macOS version
- Apple Silicon or Intel
- what you did, what you expected and what happened
- any error from the console at the bottom of the window

## Pull requests

PRs are welcome for bug fixes, translations, docs and small improvements.

For a new feature or a bigger change, open an issue first so we can agree on
it before you spend time on code.

1. Fork the repo and branch from `master`.
2. Make your change, with tests (see below).
3. Give the PR a [Conventional Commits](https://www.conventionalcommits.org)
   title, such as `fix: services list doesn't refresh` or
   `feat: filter installed packages by tap`. PRs are squash-merged, so the
   title becomes the commit and the changelog entry. CI checks the format.
4. If your change affects something the README or website describes, say so in
   the PR and we'll update the site.

By contributing, you agree your work is released under the
[MIT License](LICENSE), like the rest of mead.

## Setting up

You need Go, Node.js and the [Wails CLI](https://wails.io/docs/gettingstarted/installation),
plus Homebrew.

```sh
git clone https://github.com/<you>/mead.git
cd mead
wails3 dev -config build/config.yml
```

`wails3 dev` opens the app with hot reload. See the [README](README.md#development)
for more.

To test in a browser, use the server build (`wails3 task serve`, or
`go build -tags server`). Always start it with `MEAD_DRY_RUN=1` when a script
or an agent will click around: every changing command then only logs
`dry run: would run ...` and reports success, so a stray click on Upgrade
can't change your Homebrew, App Store apps, services or Mac. `task serve` sets
it by default.

## Before you push

```sh
go test ./...
cd frontend && npm run check
```

`npm run check` runs Prettier, ESLint, the TypeScript compiler and the tests.
CI runs the same, and both have to pass.

CI (`.github/workflows/ci.yml`) runs these in parallel jobs and ends with one
job, `ci`, that passes when the rest did. A pull request that only changes
docs skips the others. Go tests run on Linux, and the packages that differ on
macOS run there too (`scripts/ci/darwin-packages.sh` lists them); on master
macOS runs all of them. In
`internal/mcpserver` a test that takes over 5 seconds fails CI. The test that
reads your real Homebrew is off unless you set `MEAD_REAL_BREW=1`.

### Tests

Every change needs tests. Keep logic that decides things separate from code
that runs `brew` or touches the disk, so it can be tested on its own.

Each page and shared component has Storybook stories, which also run as tests
in headless Chromium. Add or update one when you change what something shows:

```sh
cd frontend
npx playwright install chromium   # once
npm run storybook:test
npm run storybook                 # to look at them
```

### Frontend

The frontend is Preact with signals. React hooks like `useState` and
`useEffect` are blocked by ESLint. See [CLAUDE.md](CLAUDE.md#frontend-state)
for which signal to use where.

Every user-visible string goes through `t()` and lives in
`frontend/src/i18n/locales/en/translation.json`.

## Translations

mead is in 12 languages. To add one:

1. Copy `frontend/src/i18n/locales/en/translation.json` to
   `frontend/src/i18n/locales/<code>/translation.json`, using a language code
   such as `nl` or `pt-BR`.
2. Translate the values. Keep every key, and leave `{{placeholders}}` and
   `<tags>` as they are.
3. Open a PR titled `feat(i18n): Dutch translation`.

The language appears in Settings automatically, and tests check that no keys
are missing. Fixes to an existing translation are welcome too.
