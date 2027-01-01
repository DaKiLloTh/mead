package brew

// SetPathForTest makes ResolveBrewPath answer path, so tests in other
// packages can run a fake brew. It returns a function that forgets it.
func SetPathForTest(path string) (restore func()) {
	brewPathMu.Lock()
	defer brewPathMu.Unlock()
	before := brewPath
	brewPath = path
	return func() {
		brewPathMu.Lock()
		defer brewPathMu.Unlock()
		brewPath = before
	}
}
