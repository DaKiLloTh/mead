We use PREACT, not react. we prefer signals and the respective ecosystem aroudn them, no legacy react states.

## Frontend state

- `useSignal` for component state.
- `useSignalRef` from `@preact/signals/utils` for DOM elements: `const inputEl = useSignalRef<HTMLInputElement | null>(null)`, then `ref={inputEl}`. Read it with `.peek()` inside effects unless the element appearing should trigger the effect.
- `useComputed` for anything derived from other state.
- `useSignalEffect` for side effects (listeners, timers, DOM work, fetches). Read the signals that should trigger it, and run the rest in `untracked()` so reads and writes inside don't re-trigger it.
- Shared or app-wide state lives in module-level signal stores in `frontend/src/context/` (`*Signal.ts`, JobsContext, UserDataContext, ConfirmContext). Expose a `use*()` reader if components want one.
- To refetch on "something changed", call `bump()` and use `useRefreshEffect` (both in `RefreshSignal.ts`).
- `useComputed` and `useSignalEffect` only re-run when a signal they read changes. They don't react to props, so key the component on a prop that should reset it.
- ESLint bans `useState`, `useReducer`, `useEffect`, `useLayoutEffect`, `useMemo`, `useCallback`, `useContext`, `useRef` and `createContext`.

## Keep the docs current

A change isn't done until the docs that describe it are updated in the same PR (or a linked mead-site PR):

- `README.md` for features, requirements, install and development steps.
- `docs/` for anything they cover (design language, architecture).
- The website, in the separate `DaKiLloTh/mead-site` repo: the homepage and FAQ (`index.html`), the feature and comparison pages (`pages/`, then run `python3 scripts/build_pages.py`), and `llms.txt`. If a feature is added, renamed or removed, or what mead sends over the network changes, the site must say so.
- If a view changes, check that `scripts/screenshots/capture.mjs` still captures it, and add new views the site shows.
- Comparison claims about other apps (`pages/compare.html`) need a source and the month they were checked.
