package brew

// curatedCollections is a small, static set of package bundles for common
// workflows. Homebrew installs mixed formula/cask names fine in one
// `brew install` call, so a whole collection installs as a single job.
// Only use packages from homebrew/core and homebrew/cask: one name brew
// can't find fails the whole install.
var curatedCollections = []Collection{
	{
		Name:        "Web Dev",
		Description: "Node, package managers, and the essentials for frontend/backend web work.",
		Packages: []CollectionPackage{
			{Name: "node"}, {Name: "yarn"}, {Name: "git"}, {Name: "gh"},
			{Name: "watchman"}, {Name: "visual-studio-code", IsCask: true},
		},
	},
	{
		Name:        "DevOps",
		Description: "Containers, orchestration, and cloud CLIs.",
		Packages: []CollectionPackage{
			{Name: "docker"}, {Name: "docker-compose"}, {Name: "kubectl"},
			{Name: "helm"}, {Name: "opentofu"}, {Name: "awscli"},
		},
	},
	{
		Name:        "Data Science",
		Description: "Python, notebooks, and data tooling.",
		Packages: []CollectionPackage{
			{Name: "python"}, {Name: "jupyterlab"}, {Name: "r"}, {Name: "pipx"},
		},
	},
	{
		Name:        "Systems & Rust",
		Description: "Rust toolchain and modern CLI replacements.",
		Packages: []CollectionPackage{
			{Name: "rustup"}, {Name: "ripgrep"}, {Name: "fd"}, {Name: "bat"}, {Name: "eza"},
		},
	},
	{
		Name:        "Databases",
		Description: "Local database servers and clients.",
		Packages: []CollectionPackage{
			{Name: "postgresql@16"}, {Name: "redis"}, {Name: "sqlite"}, {Name: "tableplus", IsCask: true},
		},
	},
}

// GetCollections returns the curated list of package collections. Every
// cask in it is a macOS .app, so without appBundles (Linux) the casks are
// left out: brew would install the rest and then fail with "This cask
// requires macOS".
func GetCollections(appBundles bool) []Collection {
	if appBundles {
		return curatedCollections
	}
	out := make([]Collection, 0, len(curatedCollections))
	for _, c := range curatedCollections {
		formulae := make([]CollectionPackage, 0, len(c.Packages))
		for _, p := range c.Packages {
			if !p.IsCask {
				formulae = append(formulae, p)
			}
		}
		c.Packages = formulae
		out = append(out, c)
	}
	return out
}

// FindCollection looks up a curated collection by name, with the same
// packages GetCollections lists.
func FindCollection(name string, appBundles bool) *Collection {
	for _, c := range GetCollections(appBundles) {
		if c.Name == name {
			return &c
		}
	}
	return nil
}
