package brew

import "os"

// MigrateArgs builds the `brew migrate` command that moves a package still
// installed under its old name to its new one. It takes the old name, which is
// what Homebrew's own message asks for.
func MigrateArgs(oldName string, isCask bool) ([]string, error) {
	if err := ValidName(oldName); err != nil {
		return nil, err
	}
	kind := "--formula"
	if isCask {
		kind = "--cask"
	}
	return []string{"migrate", kind, oldName}, nil
}

// markRenamed sets RenamedFrom on each package whose old name still has its own
// install directory. Homebrew moves most of these itself on `brew update`, so
// what's left is usually a pinned package or one from a tap it couldn't use.
func markRenamed(pkgs []BrewPackage, cellar, caskroom string) {
	for i := range pkgs {
		p := &pkgs[i]
		if !p.Installed || len(p.OldNames) == 0 {
			continue
		}
		root := cellar
		if p.IsCask {
			root = caskroom
		}
		// Homebrew's migration_needed? wants the new name to have no directory yet.
		if !p.IsCask && exists(root+"/"+p.Name) {
			continue
		}
		for _, old := range p.OldNames {
			if old != p.Name && ValidName(old) == nil && ownDir(root+"/"+old) {
				p.RenamedFrom = old
				break
			}
		}
	}
}

// ownDir is true for a real, non-empty directory. A symlink means Homebrew
// already migrated it, and an empty one is left over.
func ownDir(path string) bool {
	info, err := os.Lstat(path)
	if err != nil || !info.IsDir() {
		return false
	}
	entries, err := os.ReadDir(path)
	return err == nil && len(entries) > 0
}

func exists(path string) bool {
	_, err := os.Lstat(path)
	return err == nil
}
