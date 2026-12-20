# Build files

- `config.yml`: what `wails3 dev` runs, and which changes restart it.
- `appicon.png`, `appicon.svg`: the app icon. The build makes the `.icns` from
  the PNG.
- `darwin/Info.plist`: the app bundle's properties.
- `bin`: where builds go. Not in git.

The build steps are in `Taskfile.yml` at the root of the repo.
