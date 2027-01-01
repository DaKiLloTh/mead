package mcpserver

import (
	"context"
	"encoding/json"
	"errors"
	"mead/internal/brew"
	"mead/internal/cleanup"
	"mead/internal/installpreview"
	"mead/internal/move"
	"mead/internal/projectscan"
	"mead/internal/releasenotes"
	"mead/internal/setupcheck"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"mead/internal/snapshots"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type fake struct {
	rules    []string
	rulesOff bool
	perms    Permissions
	err      error
	refuse   string
	changes  []string
	clients  []string
	last     ChangeRequest
	planned  []PackageRef
	ui       []string
	scanned  []string
	uiReply  *UIAnswer
	since    time.Time
	until    time.Time

	mu       sync.Mutex
	activity []Activity
}

// newFake allows everything, so a test can turn things off.
func newFake() *fake {
	p := DefaultPermissions()
	for _, tool := range slices.Concat(ChangeTools, PrivateTools) {
		p.Tools[tool] = true
	}
	p.OtherTaps = true
	return &fake{perms: p}
}

func (f *fake) Installed(context.Context) ([]Package, error) {
	return []Package{{Name: "wget", Version: "1.25", Outdated: true, LatestVersion: "1.26", Tags: []string{"net"}}}, f.err
}
func (f *fake) Outdated(context.Context) ([]Update, error) {
	return []Update{{Name: "node", Installed: "22", Latest: "24", Snoozed: true}}, f.err
}
func (f *fake) Search(_ context.Context, q string) ([]Package, error) {
	return []Package{{Name: q + "-found"}}, f.err
}
func (f *fake) Info(_ context.Context, name string, cask bool) (*Details, error) {
	d := &Details{Package: Package{Name: name, Cask: cask, Outdated: true, LatestVersion: "2.0"}, Note: "keep on 1.x"}
	if !cask {
		d.Commands = []Command{{Name: name, Line: name, OnPath: true}}
	}
	return d, f.err
}
func (f *fake) ReleaseNotes(_ context.Context, name string, cask bool) (*releasenotes.Notes, error) {
	return &releasenotes.Notes{Repo: "o/" + name, URL: "https://github.com/o/" + name + "/releases", Releases: []releasenotes.Release{{Tag: "v2", Body: "Fixes a bug."}}}, f.err
}
func (f *fake) Vulnerable(context.Context) ([]Vulnerable, error) {
	return []Vulnerable{{Name: "curl", Advisory: []string{"CVE-1 (high)"}}}, f.err
}
func (f *fake) Verify(context.Context) (*Verification, error) {
	return &Verification{Verified: 9}, f.err
}
func (f *fake) Broken(context.Context) ([]Broken, error) {
	return []Broken{{Name: "ffmpeg", Missing: []string{"libx265.so"}}}, f.err
}
func (f *fake) Casks(context.Context) (*brew.CaskCheck, error) {
	return &brew.CaskCheck{Checked: 3, Issues: []brew.CaskIssue{{Name: "firefox", Kind: brew.CaskMissingApp, Missing: []string{"/Applications/Firefox.app"}}}}, f.err
}
func (f *fake) Trust(context.Context) (*TrustAnswer, error) {
	return &TrustAnswer{Supported: true, Trusted: []brew.TrustEntry{{Kind: brew.TrustFormula, Name: "hashicorp/tap/terraform", Tap: "hashicorp/tap", Item: "terraform"}}, UntrustedTaps: []string{"acme/tools"}}, f.err
}
func (f *fake) Outlook(context.Context) (*brew.Outlook, error) {
	return &brew.Outlook{Arch: "x86_64", Relevant: true, Status: brew.OutlookIntel, NoBottle: []brew.OutlookPackage{{Name: "terraform"}}}, f.err
}
func (f *fake) Setup(context.Context) (*setupcheck.Report, error) {
	return &setupcheck.Report{Brew: "/opt/homebrew/bin/brew", Checks: []setupcheck.Check{{ID: "shell", Status: "warning", Commands: []setupcheck.Command{{Kind: "shellLine", Text: "eval"}}}}}, f.err
}
func (f *fake) PlanArmMove(context.Context) (*ArmMoveAnswer, error) {
	return &ArmMoveAnswer{AppleSilicon: true, IntelHomebrew: true, Formulae: []string{"wget"}}, f.err
}
func (f *fake) Health(context.Context) (*Health, error) { return &Health{Homebrew: "5.0.0"}, f.err }
func (f *fake) Changes(_ context.Context, since, until time.Time) ([]Change, error) {
	f.since, f.until = since, until
	return []Change{{Name: "node", Action: "upgrade"}}, f.err
}
func (f *fake) Services(context.Context) ([]ServiceState, error) {
	return []ServiceState{{Name: "redis", Status: "error"}}, f.err
}
func (f *fake) Doctor(context.Context) ([]brew.DoctorWarning, error) {
	return []brew.DoctorWarning{{Text: "Unlinked kegs", Check: "check_for_unlinked_but_not_keg_only"}}, f.err
}
func (f *fake) Plan(context.Context) (*Plan, error) {
	return &Plan{Upgrades: []PlanItem{{Name: "curl", To: "8.1", Advisories: []string{"CVE-2"}}}}, f.err
}
func (f *fake) Duplicates(context.Context) (*DuplicatesAnswer, error) {
	return &DuplicatesAnswer{Groups: []brew.DuplicateGroup{{ID: "formula-and-cask:docker", Kind: brew.DupFormulaCask, Name: "docker", Judged: true}}}, f.err
}
func (f *fake) PlanInstall(_ context.Context, refs []PackageRef) (*installpreview.Preview, error) {
	f.mu.Lock()
	f.planned = refs
	f.mu.Unlock()
	items := []installpreview.Item{}
	for _, r := range refs {
		items = append(items, installpreview.Item{
			Name: r.Name, IsCask: r.Cask, Requested: true,
			Download: installpreview.Bytes{Known: true, Bytes: 1000, Human: "1 KB"},
			Disk:     installpreview.Bytes{Reason: "Homebrew doesn't publish how much space a cask takes once installed"},
		})
	}
	return &installpreview.Preview{Items: items}, f.err
}
func (f *fake) CheckApp(_ context.Context, name, _ string) (*AppCheck, error) {
	return &AppCheck{Name: name, Signed: true, Notarized: true}, f.err
}
func (f *fake) WhyInstalled(_ context.Context, name string, cask bool) (*WhyInstalled, error) {
	return &WhyInstalled{Name: name, Cask: cask, NeededBy: []string{"ffmpeg"}}, f.err
}
func (f *fake) DiskUsage(context.Context) (*DiskUsage, error) {
	return &DiskUsage{DownloadCache: "1.2GB"}, f.err
}
func (f *fake) JobLog(_ context.Context, count int, _ bool) (*JobLogAnswer, error) {
	f.last = ChangeRequest{Count: count}
	return &JobLogAnswer{Jobs: []JobRecord{
		{Title: "Upgrade wget", Status: "failed", ExitCode: 1, Output: []string{"Error: /Users/dan/x failed"}},
		{Title: "Install jq", Status: "succeeded", Output: []string{"done"}},
	}}, f.err
}
func (f *fake) Leftovers(context.Context) ([]Leftover, error) {
	return []Leftover{{Name: "OldApp", Kind: "caches"}}, f.err
}
func (f *fake) UI(_ context.Context, action, target, tip string) (*UIAnswer, error) {
	f.ui = append(f.ui, action+" "+target+" | "+tip)
	if f.uiReply != nil {
		return f.uiReply, f.err
	}
	return &UIAnswer{Done: true, Message: "shown"}, f.err
}

func (f *fake) CleanupSuggestions(context.Context) (*cleanup.Report, error) {
	return &cleanup.Report{Suggestions: []cleanup.Suggestion{{Name: "oldtool", Reason: cleanup.ReasonUnused, SizeHuman: "1.5 KiB"}}, TotalHuman: "1.5 KiB"}, f.err
}
func (f *fake) Tools(_ context.Context, commands []string) ([]Tool, error) {
	out := []Tool{}
	for _, c := range commands {
		out = append(out, Tool{Command: c, Status: ToolMissing})
	}
	return out, f.err
}
func (f *fake) Change(_ context.Context, req ChangeRequest) (ChangeResult, error) {
	f.last = req
	f.changes = append(f.changes, req.Action+" "+req.Name)
	f.clients = append(f.clients, req.Client)
	if f.refuse != "" {
		return ChangeResult{Message: f.refuse}, f.err
	}
	return ChangeResult{Done: true, Message: "approved and done"}, f.err
}
func (f *fake) Permissions() Permissions { return f.perms }
func (f *fake) Collections() []brew.Collection {
	return []brew.Collection{{Name: "Web", Packages: []brew.CollectionPackage{{Name: "node"}}}}
}
func (f *fake) Brewfile(_ context.Context, tag string) (string, error) {
	return "brew \"" + tag + "\"\n", f.err
}
func (f *fake) HouseRules(context.Context) (*HouseRulesAnswer, error) {
	if f.err != nil {
		return nil, f.err
	}
	return houseRulesAnswer(f.rules, !f.rulesOff), nil
}
func (f *fake) Snapshots(context.Context) ([]SnapshotRef, error) {
	if f.err != nil {
		return nil, f.err
	}
	return []SnapshotRef{{ID: "20261220-090000", Taken: "2026-12-20T09:00:00Z", Reason: "saved by the user", Changes: "first snapshot", Formulae: 2}}, nil
}

func (f *fake) DiffSnapshot(_ context.Context, id string) (*SnapshotDiffAnswer, error) {
	if f.err != nil {
		return nil, f.err
	}
	f.scanned = append(f.scanned, "diff:"+id)
	return &SnapshotDiffAnswer{Snapshot: SnapshotRef{ID: "20261220-090000"}, Added: []snapshots.Item{{Kind: "brew", Name: "wget"}}}, nil
}

func (f *fake) CheckBrewfile(_ context.Context, text string) (*BrewfileCheck, error) {
	return checkBrewfile(text, nil, nil)
}
func (f *fake) DescribeMoveBundle(_ context.Context, path string) (*move.Summary, error) {
	if path == "" {
		return nil, errors.New("no path")
	}
	return &move.Summary{Formulae: []string{"wget"}, Casks: []string{}, Taps: []string{}, Other: []string{}, Notes: 2}, f.err
}
func (f *fake) ScanProject(_ context.Context, path string) (*ProjectAnswer, error) {
	f.mu.Lock()
	f.scanned = append(f.scanned, path)
	f.mu.Unlock()
	if f.err != nil {
		return nil, f.err
	}
	return &ProjectAnswer{Plan: &projectscan.Plan{Name: "app", Path: path, Files: []projectscan.FileRead{{Path: "package.json", Bytes: 40}}, Skipped: []projectscan.Skipped{{Path: ".env", Reason: "secret"}},
		Items: []projectscan.Item{
			{Tool: "node", Formula: "node@22", Status: projectscan.StatusInstall, Selected: true},
			{Tool: "python", Status: projectscan.StatusManaged, Alternative: &projectscan.Alternative{Manager: "asdf", Command: "asdf install"}},
		}}}, nil
}
func (f *fake) Record(a Activity) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.activity = append(f.activity, a)
}

// connect starts the server and an MCP client talking to it.
func connect(t *testing.T, b Backend) *mcp.ClientSession {
	t.Helper()
	ctx := context.Background()
	serverEnd, clientEnd := mcp.NewInMemoryTransports()
	if _, err := New(b, "1.2.3").Connect(ctx, serverEnd, nil); err != nil {
		t.Fatal(err)
	}
	client, err := mcp.NewClient(&mcp.Implementation{Name: "test"}, nil).Connect(ctx, clientEnd, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { client.Close() })
	return client
}

func call(t *testing.T, c *mcp.ClientSession, name string, args map[string]any) (string, bool) {
	t.Helper()
	res, err := c.CallTool(context.Background(), &mcp.CallToolParams{Name: name, Arguments: args})
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return res.Content[0].(*mcp.TextContent).Text, res.IsError
}

func TestTools(t *testing.T) {
	c := connect(t, newFake())
	tools, err := c.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, tool := range tools.Tools {
		names = append(names, tool.Name)
	}
	want := "house_rules list_collections make_brewfile check_brewfile list_snapshots diff_snapshot describe_move_bundle scan_project release_notes list_installed list_updates search package_info check_vulnerabilities verify_packages find_broken_packages check_casks trust_list check_mac_outlook check_setup plan_arm_move homebrew_health check_tools list_recent_changes list_services run_doctor plan_upgrade plan_install propose_try check_app_signature why_installed disk_usage list_leftovers cleanup_suggestions find_duplicates job_log install upgrade uninstall reinstall restart_service install_version set_note set_tags snooze unsnooze ui_map ui_open_view ui_point"
	if strings.Join(slices.Sorted(slices.Values(names)), " ") != strings.Join(slices.Sorted(slices.Values(strings.Fields(want))), " ") {
		t.Errorf("tools = %v", names)
	}
	for _, tc := range []struct {
		tool string
		args map[string]any
		want string
	}{
		{"list_installed", nil, `"tags": [`},
		{"list_installed", nil, `"latestVersion": "1.26"`},
		{"list_updates", nil, `"snoozed": true`},
		{"search", map[string]any{"query": "jq"}, "jq-found"},
		{"package_info", map[string]any{"name": "jq", "cask": true}, `"note": "keep on 1.x"`},
		{"package_info", map[string]any{"name": "jq", "cask": true}, `"latestVersion": "2.0"`},
		{"check_vulnerabilities", nil, "CVE-1 (high)"},
		{"verify_packages", nil, `"verified": 9`},
		{"find_broken_packages", nil, "libx265.so"},
		{"check_casks", nil, `"kind": "missing-app"`},
		{"trust_list", nil, `"untrustedTaps"`},
		{"package_info", map[string]any{"name": "jq"}, `"line": "jq"`},
		{"check_mac_outlook", nil, `"noBottle"`},
		{"check_setup", nil, `"shellLine"`},
		{"plan_arm_move", nil, `"intelHomebrew": true`},
		{"homebrew_health", nil, `"homebrew": "5.0.0"`},
		{"run_doctor", nil, `"check": "check_for_unlinked_but_not_keg_only"`},
	} {
		got, isErr := call(t, c, tc.tool, tc.args)
		if isErr || !strings.Contains(got, tc.want) {
			t.Errorf("%s = %s (error %v), want %s", tc.tool, got, isErr, tc.want)
		}
	}
}

func TestSearchNeedsWords(t *testing.T) {
	got, isErr := call(t, connect(t, newFake()), "search", map[string]any{"query": "  "})
	if !isErr || !strings.Contains(got, "words") {
		t.Errorf("empty search = %s, %v", got, isErr)
	}
}

func TestErrorsReachTheAssistant(t *testing.T) {
	got, isErr := call(t, connect(t, &fake{perms: DefaultPermissions(), err: errors.New("brew is busy")}), "list_installed", nil)
	if !isErr || !strings.Contains(got, "brew is busy") {
		t.Errorf("got %s, %v", got, isErr)
	}
}

func toolNames(t *testing.T, c *mcp.ClientSession) string {
	t.Helper()
	tools, err := c.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, tool := range tools.Tools {
		names = append(names, tool.Name)
	}
	return strings.Join(names, " ")
}

func TestDefaultsOnlyLook(t *testing.T) {
	f := &fake{perms: DefaultPermissions()}
	names := toolNames(t, connect(t, f))
	for _, tool := range ReadTools {
		if !strings.Contains(names, tool) && !slices.Contains(PrivateTools, tool) {
			t.Errorf("%s isn't offered by default", tool)
		}
	}
	for _, tool := range slices.Concat(ChangeTools, PrivateTools) {
		if strings.Contains(" "+names+" ", " "+tool+" ") {
			t.Errorf("%s is offered by default", tool)
		}
	}
}

func TestMasterSwitch(t *testing.T) {
	f := newFake()
	f.perms.Enabled = false
	if names := toolNames(t, connect(t, f)); names != "" {
		t.Errorf("with assistants off, tools = %q", names)
	}
}

func TestTurningAToolOff(t *testing.T) {
	f := newFake()
	f.perms.Tools["check_vulnerabilities"] = false
	c := connect(t, f)
	if strings.Contains(toolNames(t, c), "check_vulnerabilities") {
		t.Error("a tool that's off was offered")
	}
	// Turned off while the assistant is connected.
	f.perms.Tools["install"] = false
	got, isErr := call(t, c, "install", map[string]any{"name": "jq"})
	if !isErr || !strings.Contains(got, "hasn't allowed assistants to use install") || len(f.changes) != 0 {
		t.Errorf("install after turning it off: %s, %v, %v", got, isErr, f.changes)
	}
	f.perms.Enabled = false
	if got, isErr = call(t, c, "list_installed", nil); !isErr {
		t.Errorf("list_installed with assistants off: %s", got)
	}
}

func TestChanges(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	for _, action := range ChangeTools {
		if slices.Contains(DataTools, action) || action == InstallVersion {
			continue // TestDataTools, TestInstallVersionTool
		}
		got, isErr := call(t, c, action, map[string]any{"name": "jq"})
		if isErr || !strings.Contains(got, "done") {
			t.Errorf("%s: %s, %v", action, got, isErr)
		}
	}
	if strings.Join(f.changes, ",") != "install jq,upgrade jq,uninstall jq,reinstall jq,restart_service jq" {
		t.Errorf("changes = %v", f.changes)
	}
	if f.clients[0] != "test" {
		t.Errorf("the assistant's own name wasn't passed on: %v", f.clients)
	}
	f.refuse = "The user said no."
	if got, isErr := call(t, c, "install", map[string]any{"name": "jq"}); !isErr || !strings.Contains(got, "said no") {
		t.Errorf("refused change = %s, %v", got, isErr)
	}
	f.refuse = ""
	f.err = errors.New("no such formula")
	if got, isErr := call(t, c, "install", map[string]any{"name": "nope"}); !isErr || !strings.Contains(got, "no such formula") {
		t.Errorf("failed change = %s, %v", got, isErr)
	}
}

func TestOtherTaps(t *testing.T) {
	f := newFake()
	f.perms.OtherTaps = false
	c := connect(t, f)
	for _, tool := range []string{"install", "package_info", "release_notes"} {
		got, isErr := call(t, c, tool, map[string]any{"name": "someone/tools/thing"})
		if !isErr || !strings.Contains(got, "Packages from other taps") {
			t.Errorf("%s from another tap: %s, %v", tool, got, isErr)
		}
	}
	if len(f.changes) != 0 {
		t.Errorf("changes = %v", f.changes)
	}
	f.perms.OtherTaps = true
	if got, isErr := call(t, c, "install", map[string]any{"name": "someone/tools/thing"}); isErr {
		t.Errorf("allowed tap: %s", got)
	}
}

func TestSearchRefusesFlags(t *testing.T) {
	got, isErr := call(t, connect(t, newFake()), "search", map[string]any{"query": "--eval-all"})
	if !isErr || !strings.Contains(got, "words") {
		t.Errorf("flag search = %s, %v", got, isErr)
	}
}

func TestLastLines(t *testing.T) {
	if got := lastLines("a\nb\nc\n", 2); got != "b\nc" {
		t.Errorf("lastLines = %q", got)
	}
	if got := lastLines("a", 5); got != "a" {
		t.Errorf("lastLines = %q", got)
	}
}

func TestPermissions(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "mead", "assistants.json")
	p := LoadPermissions(path)
	_ = os.MkdirAll(filepath.Dir(path), 0o755)
	if !p.Enabled || !p.ShareNotes || p.OtherTaps || !p.Allows("search") || p.Allows("install") {
		t.Errorf("defaults = %+v", p)
	}
	p.Tools["install"] = true
	p.Tools["search"] = false
	_ = os.WriteFile(path, []byte("{}"), 0o644)
	if err := SavePermissions(path, p); err != nil {
		t.Fatal(err)
	}
	if info, _ := os.Stat(path); info.Mode().Perm() != 0o600 {
		t.Errorf("file mode = %v", info.Mode().Perm())
	}
	if got := LoadPermissions(path); !got.Allows("install") || got.Allows("search") || got.Allows("upgrade") {
		t.Errorf("read back = %+v", got)
	}
	if !strings.HasSuffix(PermissionsFile(), filepath.Join("mead", "assistants.json")) {
		t.Errorf("PermissionsFile = %q", PermissionsFile())
	}
	if (&Real{PermissionsPath: path}).Permissions().Allows("search") {
		t.Error("Real didn't read the file")
	}
}

func TestDamagedPermissionsAllowNothing(t *testing.T) {
	path := filepath.Join(t.TempDir(), "assistants.json")
	_ = os.WriteFile(path, []byte("{not json"), 0o600)
	if p := LoadPermissions(path); p.Allows("search") || p.Allows("install") {
		t.Errorf("damaged file allowed %+v", p)
	}
	_ = os.Mkdir(path+".dir", 0o700)
	if p := LoadPermissions(path + ".dir"); p.Allows("search") {
		t.Error("an unreadable file allowed search")
	}
}

func TestOldSwitchCarriesOver(t *testing.T) {
	path := filepath.Join(t.TempDir(), "assistants.json")
	_ = os.WriteFile(path, []byte(`{"allowChanges":true}`), 0o600)
	p := LoadPermissions(path)
	if !p.Enabled || !p.Allows("install") || !p.Allows("uninstall") || !p.Allows("search") || p.OtherTaps {
		t.Errorf("2.7.0 file = %+v", p)
	}
	_ = os.WriteFile(path, []byte(`{"allowChanges":true,"tools":{"uninstall":false}}`), 0o600)
	if p := LoadPermissions(path); !p.Allows("install") || p.Allows("uninstall") {
		t.Errorf("a newer choice lost to the old switch: %+v", p)
	}
}

func TestVersionFromPlist(t *testing.T) {
	dir := t.TempDir()
	plist := filepath.Join(dir, "Info.plist")
	if got := versionFromPlist(plist); got != "dev" {
		t.Errorf("missing plist = %q", got)
	}
	_ = os.WriteFile(plist, []byte("<key>CFBundleShortVersionString</key>\n\t<string>2.7.0</string>"), 0o644)
	if got := versionFromPlist(plist); got != "2.7.0" {
		t.Errorf("version = %q", got)
	}
	if AppVersion() == "" {
		t.Error("AppVersion is empty")
	}
}

func TestDataTools(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	for tool, args := range map[string]map[string]any{
		SetNote:  {"name": "node", "note": "  held back  "},
		SetTags:  {"name": "docker", "cask": true, "tags": []string{"work"}},
		Snooze:   {"name": "docker", "cask": true, "days": 7},
		Unsnooze: {"name": "docker", "cask": true},
	} {
		if got, isErr := call(t, c, tool, args); isErr || f.last.Action != tool {
			t.Errorf("%s = %s, %v, %+v", tool, got, isErr, f.last)
		}
		switch tool {
		case SetNote:
			if f.last.Note != "held back" {
				t.Errorf("note = %q", f.last.Note)
			}
		case SetTags:
			if len(f.last.Tags) != 1 || !f.last.Cask {
				t.Errorf("tags = %+v", f.last)
			}
		case Snooze:
			if f.last.Days != 7 {
				t.Errorf("days = %d", f.last.Days)
			}
		}
	}
	if got, isErr := call(t, c, Snooze, map[string]any{"name": "docker", "days": 0}); !isErr || !strings.Contains(got, "1 to 365") {
		t.Errorf("no days = %s", got)
	}
	f.perms.ShareNotes = false
	if got, isErr := call(t, c, SetNote, map[string]any{"name": "node", "note": "x"}); !isErr || !strings.Contains(got, "share") {
		t.Errorf("without notes shared = %s", got)
	}
	if got, isErr := call(t, c, Unsnooze, map[string]any{"name": "someone/tap/x"}); isErr {
		t.Errorf("unsnooze from a tap with taps allowed = %s", got)
	}
}

func TestCheckData(t *testing.T) {
	p := DefaultPermissions()
	for _, req := range []ChangeRequest{
		{Action: SetNote, Note: strings.Repeat("a", maxNote+1)},
		{Action: SetTags, Tags: make([]string, maxTags+1)},
		{Action: SetTags, Tags: []string{strings.Repeat("a", maxTag+1)}},
		{Action: SetTags, Tags: []string{" "}},
		{Action: Snooze, Days: 366},
	} {
		if CheckData(p, req) == nil {
			t.Errorf("%+v was allowed", req)
		}
	}
	if err := CheckData(p, ChangeRequest{Action: SetTags, Tags: []string{"work"}}); err != nil {
		t.Error(err)
	}
}

func TestInstallVersionTool(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	if got, isErr := call(t, c, InstallVersion, map[string]any{"name": "jq", "version": " 1.7 "}); isErr || f.last.Version != "1.7" || f.last.Name != "jq" {
		t.Errorf("install_version = %s, %+v", got, f.last)
	}
	if got, isErr := call(t, c, InstallVersion, map[string]any{"name": "someone/tap/jq", "version": "1"}); !isErr || !strings.Contains(got, "homebrew/core") {
		t.Errorf("from a tap = %s", got)
	}
}

func TestBrewfileTools(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	if got, isErr := call(t, c, "list_collections", nil); isErr || !strings.Contains(got, "node") {
		t.Errorf("collections = %s", got)
	}
	if got, isErr := call(t, c, "make_brewfile", map[string]any{"tag": "dev"}); isErr || !strings.Contains(got, `brew \"dev\"`) {
		t.Errorf("brewfile = %s", got)
	}
	if got, isErr := call(t, c, "check_brewfile", map[string]any{"brewfile": "brew \"wget\""}); isErr || !strings.Contains(got, `"name": "wget"`) {
		t.Errorf("check = %s", got)
	}
	if got, isErr := call(t, c, "list_snapshots", nil); isErr || !strings.Contains(got, `"id": "20261220-090000"`) {
		t.Errorf("list_snapshots = %s", got)
	}
	if got, isErr := call(t, c, "diff_snapshot", map[string]any{"id": "latest"}); isErr || !strings.Contains(got, `"name": "wget"`) {
		t.Errorf("diff_snapshot = %s", got)
	}
	if got, isErr := call(t, c, "diff_snapshot", map[string]any{"id": "20261220-090000"}); isErr || !strings.Contains(got, `"added"`) {
		t.Errorf("diff_snapshot by id = %s", got)
	}
	if got, isErr := call(t, c, "diff_snapshot", map[string]any{"id": "../../etc"}); !isErr || !strings.Contains(got, "isn't a snapshot id") {
		t.Errorf("diff_snapshot with a path = %s", got)
	}
	if !slices.Contains(f.scanned, "diff:") || !slices.Contains(f.scanned, "diff:20261220-090000") {
		t.Errorf("asked for %v", f.scanned)
	}
	if got, isErr := call(t, c, "describe_move_bundle", map[string]any{"path": "/x/mead-move.zip"}); isErr || !strings.Contains(got, `"wget"`) || strings.Contains(got, "note") && !strings.Contains(got, `"notes": 2`) {
		t.Errorf("describe = %s", got)
	}
	if _, isErr := call(t, c, "describe_move_bundle", map[string]any{"path": ""}); !isErr {
		t.Error("describe with no path worked")
	}
	if got, isErr := call(t, c, "check_brewfile", map[string]any{"brewfile": "nope"}); !isErr {
		t.Errorf("not a Brewfile = %s", got)
	}
	f.err = errors.New("brew broke")
	if _, isErr := call(t, c, "make_brewfile", nil); !isErr {
		t.Error("error not passed on")
	}
	f.err = nil
	f.perms.ShareNotes = false
	if got, isErr := call(t, c, "make_brewfile", map[string]any{"tag": "dev"}); !isErr || !strings.Contains(got, "share") {
		t.Errorf("tag without sharing = %s", got)
	}
	if _, isErr := call(t, c, "make_brewfile", nil); isErr {
		t.Error("no tag needs no sharing")
	}
}

func TestReleaseNotesTool(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	got, isErr := call(t, c, "release_notes", map[string]any{"name": "jq"})
	if isErr || !strings.Contains(got, `"repo": "o/jq"`) || !strings.Contains(got, "Fixes a bug.") {
		t.Errorf("release_notes = %s, %v", got, isErr)
	}
	f.err = errors.New("GitHub said no")
	if got, isErr := call(t, c, "release_notes", map[string]any{"name": "jq"}); !isErr || !strings.Contains(got, "GitHub said no") {
		t.Errorf("error = %s, %v", got, isErr)
	}
	f.err = nil
	f.perms.Tools["release_notes"] = false
	if names := toolNames(t, connect(t, f)); strings.Contains(" "+names+" ", " release_notes ") {
		t.Error("release_notes offered after it was turned off")
	}
}

// Trusting lets Homebrew run a tap owner's code, so only the user can do it.
// trust_list reads, and no tool of any kind (even with every switch on) can
// trust or untrust.
func TestNoToolChangesTrust(t *testing.T) {
	all := DefaultPermissions()
	for _, tool := range ChangeTools {
		all.Tools[tool] = true
	}
	names := toolNames(t, connect(t, &fake{perms: all}))
	for _, name := range strings.Fields(names) {
		if strings.Contains(name, "trust") && name != "trust_list" {
			t.Errorf("tool %s could change what Homebrew trusts", name)
		}
	}
	if !slices.Contains(ReadTools, "trust_list") || slices.Contains(ChangeTools, "trust_list") || slices.Contains(PrivateTools, "trust_list") {
		t.Error("trust_list is a read tool that is on by default")
	}
	got, isErr := call(t, connect(t, &fake{perms: all}), "trust_list", nil)
	if isErr || !strings.Contains(got, "hashicorp/tap/terraform") || !strings.Contains(got, "acme/tools") {
		t.Errorf("trust_list = %s, %v", got, isErr)
	}
}

func TestInstallToolTakesOnlyTheAllowedOptions(t *testing.T) {
	f := newFake()
	f.perms.Tools["install"] = true
	c := connect(t, f)

	// The schema offers options, with the same fields the other install forms have.
	tools, err := c.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, tool := range tools.Tools {
		if tool.Name != "install" {
			continue
		}
		raw, _ := json.Marshal(tool.InputSchema)
		for _, want := range []string{`"options"`, `"name"`, `"cask"`, `"packages"`, "build_from_source", "head"} {
			if !strings.Contains(string(raw), want) {
				t.Errorf("install's schema lacks %s: %s", want, raw)
			}
		}
	}

	got, isErr := call(t, c, "install", map[string]any{"name": "jq", "options": []string{"build_from_source", "head"}})
	if isErr || !strings.Contains(got, "done") {
		t.Fatalf("install with options = %s, %v", got, isErr)
	}
	if !slices.Equal(f.last.Options, []string{"build_from_source", "head"}) {
		t.Errorf("options reached mead as %v", f.last.Options)
	}
	before := len(f.changes)
	for _, bad := range []string{"force", "ignore_dependencies", "--cc=evil", "debug", ""} {
		if got, isErr := call(t, c, "install", map[string]any{"name": "jq", "options": []string{bad}}); !isErr || !strings.Contains(got, "unknown option") {
			t.Errorf("option %q: %s, %v", bad, got, isErr)
		}
	}
	if got, isErr := call(t, c, "install", map[string]any{"name": "jq", "options": []string{"head", "head"}}); !isErr || !strings.Contains(got, "once") {
		t.Errorf("repeated: %s, %v", got, isErr)
	}
	if len(f.changes) != before {
		t.Errorf("a refused option still reached mead: %v", f.changes[before:])
	}
}

func TestCheckOptions(t *testing.T) {
	if err := CheckOptions(ChangeRequest{Action: "upgrade"}); err != nil {
		t.Error(err)
	}
	if err := CheckOptions(ChangeRequest{Action: "upgrade", Options: []string{"head"}}); err == nil {
		t.Error("options on upgrade were allowed")
	}
	if err := CheckOptions(ChangeRequest{Action: "install", Options: []string{"build_from_source"}}); err != nil {
		t.Error(err)
	}
}
