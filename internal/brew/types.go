package brew

// BrewPackage represents a Homebrew formula or cask, normalized for the frontend.
type BrewPackage struct {
	Name             string `json:"name"`
	FullName         string `json:"fullName"`
	IsCask           bool   `json:"isCask"`
	Tap              string `json:"tap"`
	Desc             string `json:"desc"`
	Homepage         string `json:"homepage"`
	License          string `json:"license"`
	Version          string `json:"version"`
	InstalledVersion string `json:"installedVersion"`
	Installed        bool   `json:"installed"`
	Outdated         bool   `json:"outdated"`
	Pinned           bool   `json:"pinned"`
	Deprecated       bool   `json:"deprecated"`
	Disabled         bool   `json:"disabled"`
	KegOnly          bool   `json:"kegOnly"`
	// KegOnlyByMacOS is set when it's keg-only because macOS has its own copy.
	// Homebrew won't link those, even with --force.
	KegOnlyByMacOS        bool     `json:"kegOnlyByMacos"`
	Caveats               string   `json:"caveats"`
	Dependencies          []string `json:"dependencies"`
	InstalledOnRequest    bool     `json:"installedOnRequest"`
	InstalledAsDependency bool     `json:"installedAsDependency"`
	AutoUpdates           bool     `json:"autoUpdates"`
	Artifacts             []string `json:"artifacts"`
	AppPaths              []string `json:"appPaths"`
	Linked                bool     `json:"linked"`
	ConflictsWith         []string `json:"conflictsWith"`
	ZapTrashPaths         []string `json:"zapTrashPaths"`
	// OtherVersions are the separate formulae Homebrew keeps for other versions
	// of this one, such as node@22 for node.
	OtherVersions []string `json:"otherVersions"`
	// HasSetup is set for a formula with a step Homebrew runs after installing
	// it, which `brew postinstall` can run again.
	HasSetup bool `json:"hasSetup"`
	// RenamedFrom is the old name this package is still installed under when
	// Homebrew renamed it and `brew migrate` hasn't moved it yet, or "".
	RenamedFrom string `json:"renamedFrom"`
	// OldNames are the names Homebrew has renamed this package from.
	OldNames []string `json:"-"`
	// SourceURL is where Homebrew downloads it from. Only release notes use it,
	// to find a GitHub repository when the homepage isn't one.
	SourceURL string `json:"-"`
	// InstalledAt is when this version was installed, as a Unix time, or 0.
	// Only assistants are told it (see internal/mcpserver).
	InstalledAt int64 `json:"-"`
	// Deprecation says why and since when this is deprecated or disabled, and
	// what replaces it. Nil when it is neither and nothing is scheduled.
	Deprecation *Deprecation `json:"deprecation,omitempty"`
}

// Deprecation is what Homebrew records about a deprecated or disabled package.
type Deprecation struct {
	// Disabled is set once Homebrew refuses to install it.
	Disabled bool `json:"disabled"`
	// Reason is Homebrew's reason: a keyword such as "unmaintained" or
	// "fails_gatekeeper_check", or free text. The frontend words the known ones.
	Reason string `json:"reason"`
	// DeprecatedOn is the day it was deprecated (YYYY-MM-DD), or "".
	DeprecatedOn string `json:"deprecatedOn"`
	// DisableOn is the day it is, or will be, disabled (YYYY-MM-DD), or "".
	DisableOn string `json:"disableOn"`
	// Replacement is the formula or cask Homebrew names as its replacement, or "".
	Replacement string `json:"replacement"`
	// ReplacementIsCask is set when Replacement is a cask.
	ReplacementIsCask bool `json:"replacementIsCask"`
}

// SearchResult is an entry returned by `brew search`, enriched with a
// batched `brew info` lookup and a relevance ranking against the query --
// see Search and rankResults in searchrank.go.
type SearchResult struct {
	Name   string `json:"name"`
	IsCask bool   `json:"isCask"`
	// Desc, Version, Homepage, Tap, Deprecated, Disabled, AutoUpdates come
	// from a single batched `brew info` call covering every result (mirrors
	// adopt.go's batching), not a lookup per row. These are "" / false if
	// the batch lookup failed for any reason -- best-effort, never blocks
	// Search from returning the name/type match itself.
	Desc        string `json:"desc"`
	Version     string `json:"version"`
	Homepage    string `json:"homepage"`
	Tap         string `json:"tap"`
	Deprecated  bool   `json:"deprecated"`
	Disabled    bool   `json:"disabled"`
	AutoUpdates bool   `json:"autoUpdates"`
	// Installs (last 30 days) and Growth (percent, Trending only) come from
	// Homebrew's public analytics and are only set by Discover.
	Installs int `json:"installs"`
	Growth   int `json:"growth"`
}

// OutdatedPackage represents an entry from `brew outdated --json=v2`.
type OutdatedPackage struct {
	Name              string   `json:"name"`
	IsCask            bool     `json:"isCask"`
	InstalledVersions []string `json:"installedVersions"`
	CurrentVersion    string   `json:"currentVersion"`
	Pinned            bool     `json:"pinned"`
	// HeldDays is how many days mead is still holding this update back
	// (Settings, "Wait before suggesting updates"). 0 means it's ready.
	HeldDays int `json:"heldDays"`
	// SecurityFix is set when the wait was skipped because the installed
	// version has open vulnerabilities.
	SecurityFix bool `json:"securityFix"`
}

// Service represents an entry from `brew services info --json`.
type Service struct {
	Name    string `json:"name"`
	Status  string `json:"status"`
	User    string `json:"user"`
	File    string `json:"file"`
	Running bool   `json:"running"`
	PID     int    `json:"pid"`
	// ExitCode is how it last ended, nil when Homebrew doesn't know.
	ExitCode     *int   `json:"exitCode,omitempty"`
	Registered   bool   `json:"registered"` // starts at login
	Command      string `json:"command"`
	WorkingDir   string `json:"workingDir"`
	LogPath      string `json:"logPath"`
	ErrorLogPath string `json:"errorLogPath"`
	// JournalUnit is the systemd unit whose journal holds the log, set on
	// Linux for a service that doesn't write a log file.
	JournalUnit string `json:"journalUnit"`
}

// TapTrust says whether Homebrew will load packages from a tap. Since
// Homebrew 6, unofficial taps need `brew trust` first.
type TapTrust string

const (
	TapOfficial  TapTrust = "official"
	TapTrusted   TapTrust = "trusted"
	TapUntrusted TapTrust = "untrusted"
	// TapTrustUnknown is for a Homebrew too old to have tap trust.
	TapTrustUnknown TapTrust = ""
)

// Tap is an installed tap, from `brew tap-info --json --installed`.
type Tap struct {
	Name         string   `json:"name"`
	Trust        TapTrust `json:"trust"`
	Remote       string   `json:"remote"`
	FormulaCount int      `json:"formulaCount"`
	CaskCount    int      `json:"caskCount"`
	LastCommit   string   `json:"lastCommit"`
}

// CacheInfo describes brew's download cache.
type CacheInfo struct {
	Path      string `json:"path"`
	SizeBytes int64  `json:"sizeBytes"`
	SizeHuman string `json:"sizeHuman"`
}

// SystemInfo is a snapshot of the local brew environment.
type SystemInfo struct {
	BrewPath        string `json:"brewPath"`
	BrewVersion     string `json:"brewVersion"`
	Prefix          string `json:"prefix"`
	Cellar          string `json:"cellar"`
	Caskroom        string `json:"caskroom"`
	InstalledForm   int    `json:"installedFormulaCount"`
	InstalledCask   int    `json:"installedCaskCount"`
	OutdatedCount   int    `json:"outdatedCount"`
	DeprecatedCount int    `json:"deprecatedCount"`
	DisabledCount   int    `json:"disabledCount"`
	PinnedCount     int    `json:"pinnedCount"`
	// HomebrewLastUpdated is when `brew update` was last run against this
	// installation, RFC3339 formatted in UTC, or "" if it can't be
	// determined. See GetHomebrewLastUpdated for how it's sourced.
	HomebrewLastUpdated string `json:"homebrewLastUpdated"`
}

// AdoptCandidate is an app in /Applications that looks like it matches an
// installable cask but isn't currently tracked by Homebrew.
type AdoptCandidate struct {
	AppName     string `json:"appName"`
	AppPath     string `json:"appPath"`
	CaskToken   string `json:"caskToken"`
	CaskDesc    string `json:"caskDesc"`
	CaskVersion string `json:"caskVersion"`
	// InstalledVersion is the app's own version, read from its Info.plist,
	// for comparison against CaskVersion before adopting. "" if it
	// couldn't be determined.
	InstalledVersion string `json:"installedVersion"`
	// MatchConfidence is "exact" (slug/token matched exactly and the
	// cask's own artifacts confirm the same app filename that's actually
	// on disk) or "possible" (matched via fuzzy name similarity, and/or
	// the cask's artifacts don't confirm the on-disk filename) -- see
	// buildMatchConfidence in adopt.go.
	MatchConfidence string `json:"matchConfidence"`
	// MatchReason explains why MatchConfidence is "possible" rather than
	// "exact". Empty for an exact match.
	MatchReason string `json:"matchReason,omitempty"`
	// PossibleDowngrade is true when InstalledVersion appears newer than
	// CaskVersion, meaning adopting (and a later `brew upgrade`) could
	// downgrade the app that's actually running.
	PossibleDowngrade bool `json:"possibleDowngrade"`
	// IsAppStoreApp is true when the app bundle carries a Mac App Store
	// receipt (Contents/_MASReceipt/receipt), meaning it was installed
	// from and updates through the App Store rather than the developer's
	// own distribution -- Homebrew's cask for the same app is usually a
	// separate, unofficial download, so the App Store is probably the
	// preferred way to keep it updated instead of adopting it here.
	IsAppStoreApp bool `json:"isAppStoreApp"`
}

// DuplicateApp flags a name that shows up as both an installed formula and
// an installed cask, which usually means the same tool got installed twice.
type DuplicateApp struct {
	Name       string `json:"name"`
	FormulaVer string `json:"formulaVersion"`
	CaskVer    string `json:"caskVersion"`
}

// MasApp represents one row from `mas list` / `mas outdated`.
type MasApp struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	InstalledVersion string `json:"installedVersion"`
	LatestVersion    string `json:"latestVersion,omitempty"`
	Outdated         bool   `json:"outdated"`
}

// MasSearchResult is one row from `mas search --price`.
type MasSearchResult struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Version string `json:"version"`
	// Price is the App Store's own text, "Free" or a currency amount.
	Price string `json:"price"`
	Free  bool   `json:"free"`
}

// Collection is a curated bundle of packages a user can install together.
type Collection struct {
	Name        string              `json:"name"`
	Description string              `json:"description"`
	Packages    []CollectionPackage `json:"packages"`
}

type CollectionPackage struct {
	Name   string `json:"name"`
	IsCask bool   `json:"isCask"`
}

// BundleEntryType classifies a Brewfile entry by the `brew bundle` DSL
// type it declares. Homebrew 7 expanded `brew bundle` well past
// formula/cask/tap: a Brewfile can now also declare mas/vscode/go/cargo/
// uv/flatpak/winget/krew/npm entries (see `brew bundle --help`). Flatpak
// entries only ever apply on Linux and WinGet only under WSL -- mead
// still recognizes the type if it sees it in a Brewfile (so parsing a
// Brewfile written on/for another platform doesn't misfire), it just
// can't act on either from this macOS build.
type BundleEntryType string

const (
	BundleEntryFormula BundleEntryType = "formula"
	BundleEntryCask    BundleEntryType = "cask"
	BundleEntryTap     BundleEntryType = "tap"
	BundleEntryMas     BundleEntryType = "mas"
	BundleEntryVSCode  BundleEntryType = "vscode"
	BundleEntryGo      BundleEntryType = "go"
	BundleEntryCargo   BundleEntryType = "cargo"
	BundleEntryUv      BundleEntryType = "uv"
	BundleEntryFlatpak BundleEntryType = "flatpak"
	BundleEntryWinget  BundleEntryType = "winget"
	BundleEntryKrew    BundleEntryType = "krew"
	BundleEntryNpm     BundleEntryType = "npm"
)

// BundleCleanupItem is one entry from a `brew bundle cleanup` dry-run
// preview -- something installed that isn't listed in the Brewfile. Type
// covers every entry kind `brew bundle cleanup` can report on; IsCask is
// kept alongside it (rather than replaced) for existing callers that only
// ever cared about the formula/cask split -- it's always exactly
// `Type == BundleEntryCask`.
type BundleCleanupItem struct {
	Name   string          `json:"name"`
	IsCask bool            `json:"isCask"`
	Type   BundleEntryType `json:"type"`
}
