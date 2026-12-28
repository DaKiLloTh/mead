# Build files

- `config.yml`: what `wails3 dev` runs, and which changes restart it.
- `appicon.png`, `icons.icns`: the app icon (Meadow with a mug of mead on a honey
  tile). Both are generated, with the menu bar mug in `internal/app/menubaricon/`,
  from the pixel art in `frontend/src/lib/pixelBee.ts` by `scripts/icons/build.mjs`.
  Run `npm run icons` in `frontend` after changing the art, and commit the result.
  The build copies `icons.icns` into the app; nothing is resized from the PNG.
- `darwin/Info.plist`: the app bundle's properties.
- `bin`: where builds go. Not in git.

The build steps are in `Taskfile.yml` at the root of the repo.
