# The website demo

The homepage and the Meadow page show the real mead window running by itself on made-up data. It is the real frontend, built with fake bindings and a scripted tour. Nothing in it is a recording, and nothing is captured from a Mac.

## Build and run

```sh
cd frontend
npm run build:demo     # writes frontend/dist-demo/ (index.html and assets/)
npm run test:demo      # drives it in Chromium (needs build:demo first)
npx vite preview --config vite.demo.config.ts    # or any static server on dist-demo/
```

`index.html` (`frontend/launcher.html`) is a small page with no app code. It holds the app window, `app.html` (`src/demo/main.tsx`), in an iframe and scales that to fit. The app sees a real 1280 by 800 window, so its media queries and viewport units behave as on a Mac. `vite.demo.config.ts` builds both. The bundle is relative (`base: './'`), so it works from any folder: the site serves it at `assets/demo/index.html`.

| Query            | Does                                                                                                        |
| ---------------- | ----------------------------------------------------------------------------------------------------------- |
| none             | Runs the tour and loops.                                                                                    |
| `?interactive=1` | No tour. Click around the fake data. Anything that would change something shows the toast "This is a demo". |

## How it works

- `@wailsio/runtime` is aliased to `src/demo/runtime.ts`. The real runtime carries the transport that calls Go over HTTP, which a web page must not have. The stand-in has what the app imports (`Call`, `Events`, `Window`, `Browser`, `Create`) and answers every call from `src/demo/backend.ts`. There is no network code in the bundle.
- `src/demo/backend.ts` lists every method of `App` in one of three groups. Reads answer from `src/demo/data.ts` (made up: 40 packages, 6 outdated, two vulnerabilities, one deprecated package, three services). Silent ones do nothing (window chrome, the menu bar, opening folders). Changing ones change nothing, finish as a job that worked, and show the toast. `backend.test.ts` reads the generated bindings and fails when a method is in none of the groups, in two, or no longer exists, so a new Go method forces a decision here.
- The project card works in the demo on a made-up web app: `ScanProject` and `PreviewProject` are reads that answer from `backend.ts`, `PickProjectFolder` is silent and `InstallProject` is a changing method, so it toasts "This is a demo".
- The install and reinstall confirms show their Options in the demo. `InstallOptionChoices` and `InstallCommandLine` are reads answered by `src/demo/installOptions.ts`, a copy of the Go allow-list (`installOptions.test.ts` reads `internal/brew/installoptions.go` and fails if the two differ), `SavedInstallOptions` answers none and `ForgetInstallOptions` is silent. `InstallWith` and `ReinstallWith` are changing methods, so they toast "This is a demo".
- Try it and Meadow work in the interactive demo without a toast. `src/demo/fakeTry.ts` ports the command building of `internal/trytool` (`TryPlan` follows the Command, Arguments and network fields, `TryCommands` gives the program a formula provides, and `FormulaCommands` lists it as the one command in package details, where Type in Terminal does nothing because a web page can't open Terminal) and `TryRun` prints made-up output over `try:output` and ends with `try:done`; Stop ends it as stopped. `src/demo/fakeChat.ts` is one made-up agent: `AssistantAgents` lists it, `AssistantStart` makes it ready and `AssistantAsk` streams a short canned reply (updates, vulnerabilities, or a line saying it is a demo). The tour never calls them, it scripts its own chat. `CheckCasks` answers with no broken casks, because a web page can't look at the visitor's disk. Maintenance > Doctor shows an invented Intel Homebrew in `/usr/local` (`armMove` in `src/demo/data.ts`; `ArmMove`, `ArmMoveSize` and `PreviewArmMove` are reads, `StartArmMove` is a changing call) and nodenv and pyenv with a Node that has no link yet (`versionManagers`; `SyncVersionManager` is a changing call), because a web page can't look at the visitor's folders. Maintenance > Snapshots lists three made-up snapshots (`snapshots` in `src/demo/data.ts`) and shows a made-up comparison and restore preview; saving, restoring, exporting and deleting one are changing calls and show the demo toast.
- Only English is bundled and the dark theme is always on (the plugin in `vite.demo.config.ts` does both). The Cytoscape chunk for the dependency graph is lazy, as in the app, and the tour never loads it.
- The window is fixed at 1280 by 800 and scaled with a CSS transform to the size of the page it is in, centred, so the pointer and toasts scale with it.

## The tour

`src/demo/tour.ts` uses `runTour` and `prepareScriptedChat` from `context/GuideTour.ts` (see [assistant.md](assistant.md#tours)). About 15 seconds: type "How do I update everything?", Meadow answers, the pointer flies to Upgrade all (`updates-upgrade-all`); then "Is anything I have vulnerable?", the Security view opens with the scan results, the pointer lands on the vulnerable row (`security-row-upgrade`); then everything resets and it starts again. Pointing at a control needs its guide id in `internal/uimap/uimap.json`, and `tour.test.ts` checks that the ids exist.

## The contract with the site

mead-site embeds it in a sandboxed iframe (`sandbox="allow-scripts"`, no `allow-same-origin`, so the page has an opaque origin and no storage) over its hand-built poster.

- The page posts the strings `"pause"` and `"play"` to the iframe. The launcher passes them to the window, which holds the tour where it is on `pause` and goes on with `play`. Other messages are ignored. It sends nothing back.
- With `prefers-reduced-motion` there is no loop. The tour runs once without delays behind a hidden window and the last frame stays: the Security view, both answers in the chat, the ring and tip on the vulnerable row.
- In tour and still mode `focus()` and `scrollIntoView()` do nothing, because across a frame boundary they take focus from the visitor and scroll the site's page. `check.mjs` scrolls a host page and focuses a field of its own, and fails if the tour moves either.
- A sandboxed page loads its module scripts with CORS, so the host must answer asset requests with `Access-Control-Allow-Origin: *` (Cloudflare Pages and GitHub Pages both do).
- The page's `<html>` carries `data-demo` (`tour`, `still` or `interactive`), `data-demo-state` (`running` or `paused`) and `data-demo-loops`, `data-demo-segment` (which part of the tour is running, which the end-to-end check waits on instead of a clock), and `window.__demo.calls` lists the fake methods called. Tests use them.

## Checks

| Layer      | File                                       | Checks                                                                                                                                                                                                                                                                                                                             |
| ---------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit       | `src/demo/backend.test.ts`                 | Every binding has one fake, ids match Wails, changing calls toast once and finish as a job, the data has what the tour needs.                                                                                                                                                                                                      |
| Unit       | `src/demo/tour.test.ts`, `runtime.test.ts` | Targets exist in the guide, the length, loop, reset, pause and play.                                                                                                                                                                                                                                                               |
| Build      | `src/demo/noNetwork.test.ts`               | Builds the demo and fails if the output has the Wails transport, `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, a worker, or loads anything that is not its own file.                                                                                                                                        |
| End to end | `scripts/demo/check.mjs`                   | On the built files in Chromium, on its own page and in a sandboxed iframe: the pointer lands on the right ids, the loop resets, pause and play, scaling, reduced motion is a still frame, interactive mode, no console error or warning, no request outside its origin (they are aborted and counted). `--shots DIR` saves frames. |

CI runs all of it on every PR (`ci.yml`).

## Size

Budget: under 400 KB gzipped for what the tour loads. `npm run build:demo` prints the sizes. The lazy chunk and the fonts are extra; the fonts are already compressed.

## Publishing

`.github/workflows/screenshots.yml` (on every release) builds and checks the demo, attaches it to the run as the `demo` artifact, and, when the mead-site token is set, copies it to `assets/demo/` in the same pull request that refreshes the screenshots. Without the token only the artifacts exist. The site's own build adds `data-demo="/assets/demo/index.html"` to the poster when that file exists (see mead-site `scripts/build_pages.py`).
