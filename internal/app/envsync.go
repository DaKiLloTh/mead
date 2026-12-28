package app

import "mead/internal/envsync"

// envSyncInputs says where to look for the version managers on this Mac.
func (a *App) envSyncInputs() envsync.Inputs {
	in := envsync.LiveInputs()
	if a.envSync != nil {
		in = a.envSync(in)
	}
	return in
}

// VersionManagers says, for nodenv, pyenv and rbenv, whether each is here and
// which of Homebrew's node, python and ruby versions it has no link for. It
// only reads folders.
func (a *App) VersionManagers() []envsync.Manager {
	return envsync.Load(a.envSyncInputs())
}

// SyncVersionManager runs brew nodenv-sync, pyenv-sync or rbenv-sync as a job.
// The commands link Homebrew's installed versions into the manager's versions
// folder under the user's home, and remove links there that point nowhere.
// They need no administrator. The name must be one of those three, and the
// manager must be on this Mac.
func (a *App) SyncVersionManager(id string) string {
	cmd := envsync.Command(id)
	title := "Sync with " + id
	if cmd == "" {
		return a.jobs.Fail("Sync version manager", "unknown version manager")
	}
	for _, m := range a.VersionManagers() {
		if m.ID != id {
			continue
		}
		switch {
		case !m.Installed:
			return a.jobs.Fail(title, id+" isn't installed")
		case !m.Available:
			return a.jobs.Fail(title, "this version of Homebrew has no brew "+cmd+" command, so update Homebrew first")
		}
		return a.jobs.Start(title, cmd)
	}
	return a.jobs.Fail(title, "unknown version manager")
}
