package installpreview

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/security"
)

// registry is a stand-in for Homebrew's container registry and a cask's
// download server. It counts what it's asked.
type registry struct {
	*httptest.Server
	mu       sync.Mutex
	requests []string
	auth     []string
	// caskStatus overrides how /cask/<name> answers HEAD.
	headStatus map[string]int
	noLength   map[string]bool
	noHead     map[string]bool
	indexDown  bool
	noAttest   bool
}

const (
	zbarSHA   = "aaaa"
	lqrSHA    = "bbbb"
	zbarManif = "sha256:zbarmanifest"
	lqrManif  = "sha256:lqrmanifest"
)

func newRegistry(t *testing.T) *registry {
	t.Helper()
	r := &registry{headStatus: map[string]int{}, noLength: map[string]bool{}, noHead: map[string]bool{}}
	r.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		r.mu.Lock()
		r.requests = append(r.requests, req.Method+" "+req.URL.Path)
		r.auth = append(r.auth, req.Header.Get("Authorization"))
		r.mu.Unlock()
		path := req.URL.Path
		switch {
		case strings.HasPrefix(path, "/v2/homebrew/core/zbar/manifests/0.23.95"), strings.HasPrefix(path, "/v2/homebrew/core/liblqr/manifests/0.4.3-1"):
			if r.indexDown {
				http.Error(w, "down", http.StatusInternalServerError)
				return
			}
			name, sha, manifest, size, disk := "zbar", zbarSHA, zbarManif, "324658", "903193"
			if strings.Contains(path, "liblqr") {
				name, sha, manifest, size, disk = "liblqr", lqrSHA, lqrManif, "66595", "308904"
			}
			_ = name
			_ = json.NewEncoder(w).Encode(map[string]any{"manifests": []any{
				map[string]any{"digest": "sha256:other", "annotations": map[string]string{"sh.brew.bottle.digest": "other", "sh.brew.bottle.size": "1", "sh.brew.bottle.installed_size": "1"}},
				map[string]any{"digest": manifest, "annotations": map[string]string{"sh.brew.bottle.digest": sha, "sh.brew.bottle.size": size, "sh.brew.bottle.installed_size": disk}},
			}})
		case strings.Contains(path, "/manifests/sha256:"):
			ann := map[string]string{"org.opencontainers.image.title": "x"}
			if !r.noAttest {
				ann["sh.brew.attestation"] = "{}"
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"annotations": ann})
		case strings.Contains(path, "/blobs/"):
			w.Header().Set("Content-Length", "424242")
		case strings.HasPrefix(path, "/cask/"):
			name := strings.TrimPrefix(path, "/cask/")
			if st := r.headStatus[name]; st != 0 {
				w.WriteHeader(st)
				return
			}
			if req.Method == http.MethodHead && r.noHead[name] {
				w.WriteHeader(http.StatusMethodNotAllowed)
				return
			}
			if r.noLength[name] {
				w.Header().Set("Transfer-Encoding", "chunked")
				w.WriteHeader(http.StatusOK)
				return
			}
			if req.Header.Get("Range") != "" {
				w.Header().Set("Content-Range", "bytes 0-0/5000000")
				w.WriteHeader(http.StatusPartialContent)
				_, _ = w.Write([]byte("x"))
				return
			}
			w.Header().Set("Content-Length", "169394130")
		default:
			http.NotFound(w, req)
		}
	}))
	t.Cleanup(r.Close)
	return r
}

func (r *registry) count(prefix string) int {
	r.mu.Lock()
	defer r.mu.Unlock()
	n := 0
	for _, q := range r.requests {
		if strings.HasPrefix(q, prefix) {
			n++
		}
	}
	return n
}

func (r *registry) host() string {
	u, _ := url.Parse(r.URL)
	return u.Host
}

func formulaJSON(r *registry, name, version string, revision, rebuild int, sha, tap string, tags ...string) map[string]any {
	files := map[string]any{}
	for _, tag := range tags {
		files[tag] = map[string]any{"url": r.URL + "/v2/homebrew/core/" + name + "/blobs/sha256:" + sha, "sha256": sha}
	}
	return map[string]any{
		"name": name, "full_name": name, "tap": tap, "aliases": []string{}, "oldnames": []string{},
		"versions": map[string]any{"stable": version}, "revision": revision,
		"bottle": map[string]any{"stable": map[string]any{"rebuild": rebuild, "root_url": r.URL + "/v2/homebrew/core", "files": files}},
	}
}

type fixture struct {
	reg      *registry
	formulae map[string]map[string]any
	casks    map[string]map[string]any
	trust    string
	trustErr error
	tagsOut  string
	plan     func(formulae, casks []string) (brew.InstallPlan, error)
	scan     func([]brew.BrewPackage) ([]security.VulnResult, error)
	lookups  bool
	brewRuns atomic.Int32
}

func newFixture(t *testing.T) (*fixture, *Previewer) {
	t.Helper()
	reg := newRegistry(t)
	fx := &fixture{reg: reg, lookups: true, trust: `{"taps":[],"formulae":[],"casks":[],"commands":[]}`,
		tagsOut: "arm64_tahoe\narm64\ntahoe\ngolden_gate,tahoe,sequoia,sonoma\n",
		formulae: map[string]map[string]any{
			"zbar":   formulaJSON(reg, "zbar", "0.23.95", 0, 0, zbarSHA, "homebrew/core", "arm64_tahoe"),
			"liblqr": formulaJSON(reg, "liblqr", "0.4.3", 0, 1, lqrSHA, "homebrew/core", "arm64_sequoia"),
		},
		casks: map[string]map[string]any{
			"firefox": {"token": "firefox", "full_token": "firefox", "tap": "homebrew/cask", "version": "162.0",
				"url": reg.URL + "/cask/firefox", "url_specs": map[string]any{}, "artifacts": []any{map[string]any{"app": []string{"Firefox.app"}}}},
		},
		plan: func(formulae, casks []string) (brew.InstallPlan, error) {
			plan := brew.InstallPlan{Packages: []brew.PlannedInstall{}}
			for _, n := range formulae {
				plan.Packages = append(plan.Packages, brew.PlannedInstall{Name: n, Version: "1"})
				if n == "zbar" {
					plan.Packages = append(plan.Packages, brew.PlannedInstall{Name: "liblqr", Version: "0.4.3", Dependency: true})
				}
			}
			for _, n := range casks {
				plan.Packages = append(plan.Packages, brew.PlannedInstall{Name: n, IsCask: true})
			}
			return plan, nil
		},
		scan: func(pkgs []brew.BrewPackage) ([]security.VulnResult, error) {
			out := []security.VulnResult{}
			for _, p := range pkgs {
				r := security.VulnResult{Name: p.Name, Open: []security.Vulnerability{}, Patched: []security.Vulnerability{}}
				if p.Name == "zbar" {
					r.Open = []security.Vulnerability{{ID: "CVE-1", Severity: security.VulnSeverityMedium}, {ID: "CVE-2", Severity: security.VulnSeverityCritical}}
					r.Patched = []security.Vulnerability{{ID: "CVE-0"}}
				}
				out = append(out, r)
			}
			return out, nil
		},
	}
	pv := &Previewer{
		Client:        reg.Client(),
		RegistryHosts: []string{reg.host()},
		Lookups:       func() bool { return fx.lookups },
		Plan: func(_ context.Context, formulae, casks []string) (brew.InstallPlan, error) {
			return fx.plan(formulae, casks)
		},
		Scan: func(_ context.Context, pkgs []brew.BrewPackage) ([]security.VulnResult, error) { return fx.scan(pkgs) },
		Brew: func(_ context.Context, args ...string) (string, error) {
			fx.brewRuns.Add(1)
			switch args[0] {
			case "ruby":
				return fx.tagsOut, nil
			case "trust":
				return fx.trust, fx.trustErr
			case "info":
				return fx.info(args[2:])
			}
			return "", fmt.Errorf("unexpected brew %v", args)
		},
	}
	return fx, pv
}

func (fx *fixture) info(args []string) (string, error) {
	kind := ""
	if len(args) > 0 && strings.HasPrefix(args[0], "--") {
		kind, args = args[0], args[1:]
	}
	out := map[string]any{"formulae": []any{}, "casks": []any{}}
	for _, n := range args {
		if f, ok := fx.formulae[n]; ok && kind != "--cask" {
			out["formulae"] = append(out["formulae"].([]any), f)
		} else if c, ok := fx.casks[n]; ok && kind != "--formula" {
			out["casks"] = append(out["casks"].([]any), c)
		} else {
			return "", errors.New("No available formula or cask with the name \"" + n + "\"")
		}
	}
	b, _ := json.Marshal(out)
	return string(b), nil
}

func item(t *testing.T, pv *Preview, name string) Item {
	t.Helper()
	for _, it := range pv.Items {
		if it.Name == name {
			return it
		}
	}
	t.Fatalf("no %s in %+v", name, pv.Items)
	return Item{}
}

func TestPreviewSizesTotalsAndDependencies(t *testing.T) {
	fx, pv := newFixture(t)
	got, err := pv.Preview(t.Context(), []Target{{Name: "zbar"}, {Name: "firefox", IsCask: true}}, Options{Vulns: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Items) != 3 || got.Items[0].Name != "zbar" || got.Items[1].Name != "firefox" || got.Items[2].Name != "liblqr" {
		t.Fatalf("items = %+v", got.Items)
	}
	z, l, f := item(t, got, "zbar"), item(t, got, "liblqr"), item(t, got, "firefox")
	if !z.Requested || l.Requested || !f.Requested {
		t.Errorf("requested: %v %v %v", z.Requested, l.Requested, f.Requested)
	}
	if z.Download.Bytes != 324658 || z.Download.Source != SourceManifest || z.Disk.Bytes != 903193 || z.Disk.Human != "903.2 KB" {
		t.Errorf("zbar sizes = %+v %+v", z.Download, z.Disk)
	}
	// liblqr's bottle is for an older macOS, which Homebrew falls back to, and has a rebuild.
	if l.Build != BuildBottle || l.Download.Bytes != 66595 || l.Disk.Bytes != 308904 || l.Version != "0.4.3" {
		t.Errorf("liblqr = %+v", l)
	}
	if z.Attestation.State != AttestationPublished || l.Attestation.State != AttestationPublished {
		t.Errorf("attestations = %+v %+v", z.Attestation, l.Attestation)
	}
	if f.Build != BuildDownload || f.Download.Bytes != 169394130 || f.Download.Source != SourceCask || f.Disk.Known || f.Disk.Reason == "" {
		t.Errorf("firefox = %+v", f)
	}
	if f.Attestation.State != AttestationUnknown || f.Attestation.Reason == "" || f.NeedsAdmin {
		t.Errorf("firefox attestation/admin = %+v %v", f.Attestation, f.NeedsAdmin)
	}
	if want := int64(324658 + 66595 + 169394130); got.Download.Bytes != want || got.Download.Known != 3 || got.Download.Unknown != 0 {
		t.Errorf("download total = %+v", got.Download)
	}
	if got.OnDisk.Bytes != 903193+308904 || got.OnDisk.Known != 2 || got.OnDisk.Unknown != 1 {
		t.Errorf("on disk total = %+v", got.OnDisk)
	}
	if z.Vulns.State != VulnsChecked || z.Vulns.Open != 2 || z.Vulns.Patched != 1 || z.Vulns.Highest != "critical" || len(z.Vulns.IDs) != 2 {
		t.Errorf("zbar vulns = %+v", z.Vulns)
	}
	if l.Vulns.State != VulnsChecked || l.Vulns.Open != 0 || f.Vulns.State != VulnsUnknown || f.Vulns.Reason == "" {
		t.Errorf("other vulns = %+v %+v", l.Vulns, f.Vulns)
	}
	for _, a := range fx.reg.auth {
		_ = a
	}
	if n := fx.reg.count("HEAD /cask/firefox"); n != 1 {
		t.Errorf("cask HEADs = %d", n)
	}
}

func TestPreviewRemembersSizes(t *testing.T) {
	fx, pv := newFixture(t)
	for range 2 {
		if _, err := pv.Preview(t.Context(), []Target{{Name: "zbar"}, {Name: "firefox", IsCask: true}}, Options{}); err != nil {
			t.Fatal(err)
		}
	}
	if n := fx.reg.count("GET /v2/homebrew/core/zbar/manifests/0.23.95"); n != 1 {
		t.Errorf("zbar's index was asked for %d times", n)
	}
	if n := fx.reg.count("HEAD /cask/firefox"); n != 1 {
		t.Errorf("firefox was sized %d times", n)
	}
	// The cask's size is only remembered for an hour.
	now := time.Now()
	pv.now = func() time.Time { return now.Add(2 * time.Hour) }
	if _, err := pv.Preview(t.Context(), []Target{{Name: "firefox", IsCask: true}}, Options{}); err != nil {
		t.Fatal(err)
	}
	if n := fx.reg.count("HEAD /cask/firefox"); n != 2 {
		t.Errorf("after an hour firefox was sized %d times", n)
	}
}

func TestRegistryGetsHomebrewsAnonymousToken(t *testing.T) {
	fx, pv := newFixture(t)
	if _, err := pv.Preview(t.Context(), []Target{{Name: "zbar"}}, Options{}); err != nil {
		t.Fatal(err)
	}
	for i, q := range fx.reg.requests {
		want := "Bearer QQ=="
		if i < len(fx.reg.auth) && fx.reg.auth[i] != want {
			t.Errorf("%s was sent %q", q, fx.reg.auth[i])
		}
	}
	// A cask's download server doesn't get it.
	fx.reg.mu.Lock()
	fx.reg.auth = nil
	fx.reg.requests = nil
	fx.reg.mu.Unlock()
	pv.cache = nil
	if _, err := pv.Preview(t.Context(), []Target{{Name: "firefox", IsCask: true}}, Options{}); err != nil {
		t.Fatal(err)
	}
	for _, a := range fx.reg.auth {
		if a != "" {
			t.Errorf("a cask server was sent %q", a)
		}
	}
}

func TestPreviewBuildsFromSource(t *testing.T) {
	fx, pv := newFixture(t)
	// A bottle for another CPU only.
	fx.formulae["zbar"] = formulaJSON(fx.reg, "zbar", "0.23.95", 0, 0, zbarSHA, "homebrew/core", "x86_64_linux")
	got, err := pv.Preview(t.Context(), []Target{{Name: "zbar"}}, Options{})
	if err != nil {
		t.Fatal(err)
	}
	z := item(t, got, "zbar")
	if z.Build != BuildSource || !strings.Contains(z.BuildReason, "arm64_tahoe") || z.Download.Known || z.Download.Reason == "" || z.Disk.Reason == "" {
		t.Errorf("zbar = %+v", z)
	}
	if z.Attestation.State != AttestationUnknown {
		t.Errorf("attestation = %+v", z.Attestation)
	}
	// No bottles at all.
	fx.formulae["zbar"] = formulaJSON(fx.reg, "zbar", "0.23.95", 0, 0, zbarSHA, "homebrew/core")
	got, _ = pv.Preview(t.Context(), []Target{{Name: "zbar"}}, Options{})
	if z := item(t, got, "zbar"); z.Build != BuildSource || !strings.Contains(z.BuildReason, "no bottle") {
		t.Errorf("no bottles = %+v", z)
	}
	if fx.reg.count("GET /v2/homebrew/core/zbar") != 0 {
		t.Error("asked the registry about a package it has no bottle of")
	}
}

func TestPreviewUsesBrewsSizeForASourceBuildThatHasOne(t *testing.T) {
	fx, pv := newFixture(t)
	fx.formulae["zbar"] = formulaJSON(fx.reg, "zbar", "0.23.95", 0, 0, zbarSHA, "homebrew/core", "x86_64_linux")
	fx.plan = func([]string, []string) (brew.InstallPlan, error) {
		return brew.InstallPlan{Packages: []brew.PlannedInstall{{Name: "zbar", Size: "1.5MB"}}}, nil
	}
	got, _ := pv.Preview(t.Context(), []Target{{Name: "zbar"}}, Options{})
	if z := item(t, got, "zbar"); !z.Download.Known || z.Download.Bytes != 1500000 || z.Download.Source != SourceBrew {
		t.Errorf("zbar = %+v", z.Download)
	}
}

func TestPreviewWithLookupsOffAsksNoServer(t *testing.T) {
	fx, pv := newFixture(t)
	fx.lookups = false
	fx.plan = func([]string, []string) (brew.InstallPlan, error) {
		return brew.InstallPlan{Packages: []brew.PlannedInstall{{Name: "zbar", Size: "324.7KB"}, {Name: "liblqr", Dependency: true}, {Name: "firefox", IsCask: true}}}, nil
	}
	got, err := pv.Preview(t.Context(), []Target{{Name: "zbar"}, {Name: "firefox", IsCask: true}}, Options{})
	if err != nil {
		t.Fatal(err)
	}
	if !got.LookupsOff || len(fx.reg.requests) != 0 {
		t.Errorf("lookups off = %v, requests = %v", got.LookupsOff, fx.reg.requests)
	}
	z, l, f := item(t, got, "zbar"), item(t, got, "liblqr"), item(t, got, "firefox")
	if !z.Download.Known || z.Download.Source != SourceBrew || z.Disk.Known || !strings.Contains(z.Disk.Reason, "Settings") {
		t.Errorf("zbar = %+v", z)
	}
	if l.Download.Known || !strings.Contains(l.Download.Reason, "Settings") || f.Download.Known || !strings.Contains(f.Download.Reason, "Settings") {
		t.Errorf("liblqr/firefox = %+v %+v", l.Download, f.Download)
	}
	if got.Download.Known != 1 || got.Download.Unknown != 2 {
		t.Errorf("total = %+v", got.Download)
	}
}

func TestPreviewWhenTheRegistryIsDown(t *testing.T) {
	fx, pv := newFixture(t)
	fx.reg.indexDown = true
	got, err := pv.Preview(t.Context(), []Target{{Name: "zbar"}}, Options{})
	if err != nil {
		t.Fatal(err)
	}
	z := item(t, got, "zbar")
	// The download's own header still gives the size.
	if !z.Download.Known || z.Download.Bytes != 424242 || z.Download.Source != SourceBottle {
		t.Errorf("download = %+v", z.Download)
	}
	if z.Disk.Known || !strings.Contains(z.Disk.Reason, "500") || z.Attestation.State != AttestationUnknown {
		t.Errorf("disk/attestation = %+v %+v", z.Disk, z.Attestation)
	}
}

func TestPreviewReportsABottleWithoutAnAttestation(t *testing.T) {
	fx, pv := newFixture(t)
	fx.reg.noAttest = true
	got, _ := pv.Preview(t.Context(), []Target{{Name: "zbar"}}, Options{})
	if z := item(t, got, "zbar"); z.Attestation.State != AttestationNone {
		t.Errorf("attestation = %+v", z.Attestation)
	}
}

func TestPreviewRevisionAndRebuildNameTheIndex(t *testing.T) {
	fx, pv := newFixture(t)
	fx.formulae["zbar"] = formulaJSON(fx.reg, "zbar", "0.23.95", 2, 0, zbarSHA, "homebrew/core", "arm64_tahoe")
	_, _ = pv.Preview(t.Context(), []Target{{Name: "zbar"}}, Options{})
	if fx.reg.count("GET /v2/homebrew/core/zbar/manifests/0.23.95_2") != 1 {
		t.Errorf("requests = %v", fx.reg.requests)
	}
	if item(t, mustPreview(t, pv, "liblqr"), "liblqr").Download.Bytes != 66595 {
		t.Error("rebuild 1 should ask for 0.4.3-1")
	}
}

func mustPreview(t *testing.T, pv *Previewer, name string) *Preview {
	t.Helper()
	got, err := pv.Preview(t.Context(), []Target{{Name: name}}, Options{})
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func TestPreviewTrust(t *testing.T) {
	fx, pv := newFixture(t)
	fx.formulae["tool"] = formulaJSON(fx.reg, "tool", "1", 0, 0, "cccc", "someone/tap", "arm64_tahoe")
	fx.formulae["tool"]["full_name"] = "someone/tap/tool"
	fx.formulae["other"] = formulaJSON(fx.reg, "other", "1", 0, 0, "dddd", "else/tap", "arm64_tahoe")
	fx.formulae["other"]["full_name"] = "else/tap/other"
	fx.casks["thing"] = map[string]any{"token": "thing", "full_token": "else/tap/thing", "tap": "else/tap", "url": "", "artifacts": []any{}}
	fx.trust = `{"taps":["Someone/Tap"],"formulae":[],"casks":["else/tap/thing"]}`
	fx.plan = func(f, c []string) (brew.InstallPlan, error) {
		out := brew.InstallPlan{Packages: []brew.PlannedInstall{}}
		for _, n := range f {
			out.Packages = append(out.Packages, brew.PlannedInstall{Name: n})
		}
		for _, n := range c {
			out.Packages = append(out.Packages, brew.PlannedInstall{Name: n, IsCask: true})
		}
		return out, nil
	}
	got, err := pv.Preview(t.Context(), []Target{{Name: "zbar"}, {Name: "tool"}, {Name: "other"}, {Name: "thing", IsCask: true}}, Options{})
	if err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]string{"zbar": TrustOfficial, "tool": TrustTrusted, "other": TrustUntrusted, "thing": TrustTrusted} {
		if got := item(t, got, name).Trust; got.State != want {
			t.Errorf("%s trust = %+v, want %s", name, got, want)
		}
	}
	if it := item(t, got, "other"); it.FullName != "else/tap/other" || it.Tap != "else/tap" {
		t.Errorf("other = %+v", it)
	}

	fx.trustErr = errors.New("Unknown command: trust")
	got, _ = pv.Preview(t.Context(), []Target{{Name: "zbar"}, {Name: "other"}}, Options{})
	if o := item(t, got, "other").Trust; o.State != TrustUnknown || !strings.Contains(o.Reason, "Homebrew 6") {
		t.Errorf("old Homebrew = %+v", o)
	}
	if z := item(t, got, "zbar").Trust; z.State != TrustOfficial {
		t.Errorf("an official tap needs no trust list: %+v", z)
	}
}

func TestPreviewCaskAdminAndDownloadAddress(t *testing.T) {
	fx, pv := newFixture(t)
	pkg := func(extra map[string]any) map[string]any {
		c := map[string]any{"token": "zoom", "full_token": "zoom", "tap": "homebrew/cask", "url": fx.reg.URL + "/cask/zoom", "url_specs": map[string]any{}, "artifacts": []any{map[string]any{"pkg": []string{"x.pkg"}}}}
		for k, v := range extra {
			c[k] = v
		}
		return c
	}
	fx.casks["zoom"] = pkg(nil)
	got, _ := pv.Preview(t.Context(), []Target{{Name: "zoom", IsCask: true}}, Options{})
	if z := item(t, got, "zoom"); !z.NeedsAdmin || z.AdminReason != "pkg" || !z.Download.Known {
		t.Errorf("a pkg cask = %+v", z)
	}
	fx.casks["zoom"] = pkg(map[string]any{"artifacts": []any{map[string]any{"installer": []any{map[string]any{"script": map[string]any{"executable": "x", "sudo": true}}}}}})
	got, _ = pv.Preview(t.Context(), []Target{{Name: "zoom", IsCask: true}}, Options{})
	if z := item(t, got, "zoom"); !z.NeedsAdmin || z.AdminReason != "installer script" {
		t.Errorf("an installer script cask = %+v", z)
	}
	for name, tc := range map[string]struct {
		extra map[string]any
		want  string
	}{
		"special handling": {map[string]any{"url_specs": map[string]any{"cookies": map[string]any{"a": "b"}}}, "special handling"},
		"no address":       {map[string]any{"url": ""}, "doesn't give a download address"},
		"not web":          {map[string]any{"url": "file:///x"}, "isn't a web address"},
	} {
		fx.casks["zoom"] = pkg(tc.extra)
		pv.cache = nil
		got, _ := pv.Preview(t.Context(), []Target{{Name: "zoom", IsCask: true}}, Options{})
		if z := item(t, got, "zoom"); z.Download.Known || !strings.Contains(z.Download.Reason, tc.want) {
			t.Errorf("%s: %+v", name, z.Download)
		}
	}
	// A verified host in url_specs is just a label.
	fx.casks["zoom"] = pkg(map[string]any{"url_specs": map[string]any{"verified": "x.example"}})
	pv.cache = nil
	got, _ = pv.Preview(t.Context(), []Target{{Name: "zoom", IsCask: true}}, Options{})
	if z := item(t, got, "zoom"); !z.Download.Known {
		t.Errorf("verified: %+v", z.Download)
	}
}

func TestPreviewCaskServersThatRefuseOrStaySilent(t *testing.T) {
	fx, pv := newFixture(t)
	for _, n := range []string{"headless", "silent", "forbidden"} {
		fx.casks[n] = map[string]any{"token": n, "full_token": n, "tap": "homebrew/cask", "url": fx.reg.URL + "/cask/" + n, "artifacts": []any{}}
	}
	fx.reg.noHead["headless"] = true
	fx.reg.noLength["silent"] = true
	fx.reg.headStatus["forbidden"] = http.StatusForbidden
	got, err := pv.Preview(t.Context(), []Target{{Name: "headless", IsCask: true}, {Name: "silent", IsCask: true}, {Name: "forbidden", IsCask: true}}, Options{})
	if err != nil {
		t.Fatal(err)
	}
	// A server that won't answer HEAD is asked for its first byte.
	if h := item(t, got, "headless"); !h.Download.Known || h.Download.Bytes != 5000000 {
		t.Errorf("headless = %+v", h.Download)
	}
	if s := item(t, got, "silent"); s.Download.Known || !strings.Contains(s.Download.Reason, "didn't say how big") {
		t.Errorf("silent = %+v", s.Download)
	}
	if f := item(t, got, "forbidden"); f.Download.Known || !strings.Contains(f.Download.Reason, "403") {
		t.Errorf("forbidden = %+v", f.Download)
	}
	if got.Download.Known != 1 || got.Download.Unknown != 2 {
		t.Errorf("total = %+v", got.Download)
	}
}

func TestPreviewWhenTheServerCantBeReached(t *testing.T) {
	fx, pv := newFixture(t)
	fx.casks["gone"] = map[string]any{"token": "gone", "full_token": "gone", "tap": "homebrew/cask", "url": "http://127.0.0.1:1/x", "artifacts": []any{}}
	got, _ := pv.Preview(t.Context(), []Target{{Name: "gone", IsCask: true}}, Options{})
	if g := item(t, got, "gone"); g.Download.Known || !strings.Contains(g.Download.Reason, "couldn't reach 127.0.0.1:1") {
		t.Errorf("gone = %+v", g.Download)
	}
}

func TestPreviewAlreadyInstalledAddsNothing(t *testing.T) {
	fx, pv := newFixture(t)
	fx.plan = func([]string, []string) (brew.InstallPlan, error) {
		return brew.InstallPlan{Packages: []brew.PlannedInstall{}}, nil
	}
	got, err := pv.Preview(t.Context(), []Target{{Name: "zbar"}}, Options{Vulns: true})
	if err != nil {
		t.Fatal(err)
	}
	z := item(t, got, "zbar")
	if !z.AlreadyInstalled || got.Download.Known != 0 || got.Download.Unknown != 0 || got.Download.Human != "" {
		t.Errorf("zbar = %+v, total = %+v", z, got.Download)
	}
	if len(fx.reg.requests) != 0 {
		t.Errorf("asked about what's installed: %v", fx.reg.requests)
	}
}

func TestPreviewWhenBrewCantPlan(t *testing.T) {
	fx, pv := newFixture(t)
	fx.plan = func([]string, []string) (brew.InstallPlan, error) {
		return brew.InstallPlan{}, errors.New("Error: Unknown option: --dry-run")
	}
	got, err := pv.Preview(t.Context(), []Target{{Name: "zbar"}}, Options{})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(got.PlanReason, "--dry-run") || len(got.Items) != 1 {
		t.Errorf("preview = %+v", got)
	}
	// What was asked for is still sized, and isn't called installed.
	if z := got.Items[0]; z.AlreadyInstalled || !z.Download.Known {
		t.Errorf("zbar = %+v", z)
	}
}

func TestPreviewPackageBrewDoesntKnow(t *testing.T) {
	fx, pv := newFixture(t)
	fx.plan = func(f, _ []string) (brew.InstallPlan, error) {
		return brew.InstallPlan{Packages: []brew.PlannedInstall{{Name: f[0]}}}, nil
	}
	got, err := pv.Preview(t.Context(), []Target{{Name: "nonesuch"}}, Options{Vulns: true})
	if err != nil {
		t.Fatal(err)
	}
	n := item(t, got, "nonesuch")
	if n.Error == "" || n.Trust.State != TrustUnknown || n.Vulns.State != VulnsUnknown || n.Download.Known {
		t.Errorf("nonesuch = %+v", n)
	}
}

func TestPreviewOneBadNameDoesntSpoilTheBatch(t *testing.T) {
	fx, pv := newFixture(t)
	fx.plan = func(f, _ []string) (brew.InstallPlan, error) {
		out := brew.InstallPlan{}
		for _, n := range f {
			out.Packages = append(out.Packages, brew.PlannedInstall{Name: n})
		}
		return out, nil
	}
	got, _ := pv.Preview(t.Context(), []Target{{Name: "zbar"}, {Name: "nonesuch"}}, Options{})
	if z := item(t, got, "zbar"); z.Error != "" || !z.Download.Known {
		t.Errorf("zbar = %+v", z)
	}
	if n := item(t, got, "nonesuch"); n.Error == "" {
		t.Errorf("nonesuch = %+v", n)
	}
}

func TestPreviewVulnsPendingThenFilledIn(t *testing.T) {
	_, pv := newFixture(t)
	got, _ := pv.Preview(t.Context(), []Target{{Name: "zbar"}, {Name: "firefox", IsCask: true}}, Options{})
	if z := item(t, got, "zbar"); z.Vulns.State != VulnsPending {
		t.Errorf("zbar = %+v", z.Vulns)
	}
	found := pv.CheckVulns(t.Context(), []string{"zbar", "liblqr", "-x"})
	if found["zbar"].Open != 2 || found["liblqr"].State != VulnsChecked || found["-x"].State != VulnsUnknown {
		t.Errorf("found = %+v", found)
	}
	if len(pv.CheckVulns(t.Context(), nil)) != 0 || len(pv.CheckVulns(t.Context(), []string{"-x"})) != 1 {
		t.Error("nothing to check")
	}
}

func TestVulnsWhenTheScanFails(t *testing.T) {
	fx, pv := newFixture(t)
	fx.scan = func([]brew.BrewPackage) ([]security.VulnResult, error) { return nil, errors.New("offline") }
	got, _ := pv.Preview(t.Context(), []Target{{Name: "zbar"}}, Options{Vulns: true})
	if z := item(t, got, "zbar"); z.Vulns.State != VulnsUnknown || z.Vulns.Reason != "offline" {
		t.Errorf("zbar = %+v", z.Vulns)
	}
	fx.scan = func(pkgs []brew.BrewPackage) ([]security.VulnResult, error) {
		return []security.VulnResult{{Name: "zbar", Skipped: true}, {Name: "liblqr", Error: "no network"}}, nil
	}
	found := pv.CheckVulns(t.Context(), []string{"zbar", "liblqr", "missing"})
	if !strings.Contains(found["zbar"].Reason, "source address") || found["liblqr"].Reason != "no network" || found["missing"].State != VulnsUnknown {
		t.Errorf("found = %+v", found)
	}
}

func TestPreviewRefusesBadTargets(t *testing.T) {
	_, pv := newFixture(t)
	many := []Target{}
	for i := range MaxTargets + 1 {
		many = append(many, Target{Name: fmt.Sprintf("p%d", i)})
	}
	for name, targets := range map[string][]Target{"none": nil, "flag": {{Name: "--force"}}, "empty": {{Name: " "}}, "many": many} {
		if _, err := pv.Preview(t.Context(), targets, Options{}); err == nil {
			t.Errorf("%s was accepted", name)
		}
	}
	got, err := pv.Preview(t.Context(), []Target{{Name: "zbar"}, {Name: "zbar"}, {Name: " zbar "}}, Options{})
	if err != nil || len(got.Items) != 2 {
		t.Errorf("repeats: %+v, %v", got, err)
	}
}

func TestPreviewStopsWhenCancelled(t *testing.T) {
	_, pv := newFixture(t)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := pv.Preview(ctx, []Target{{Name: "zbar"}}, Options{}); !errors.Is(err, context.Canceled) {
		t.Errorf("err = %v", err)
	}
}

func TestBottleTags(t *testing.T) {
	got, err := parseBottleTags("arm64_tahoe\narm64\ntahoe\ngolden_gate,tahoe,sequoia,sonoma\n")
	want := []string{"arm64_tahoe", "arm64_sequoia", "arm64_sonoma", "all"}
	if err != nil || strings.Join(got, " ") != strings.Join(want, " ") {
		t.Errorf("got %v, %v", got, err)
	}
	got, _ = parseBottleTags("sonoma\nx86_64\nsonoma\ngolden_gate,tahoe,sequoia,sonoma,ventura")
	if strings.Join(got, " ") != "sonoma ventura all" {
		t.Errorf("intel = %v", got)
	}
	got, _ = parseBottleTags("x86_64_linux\nx86_64\nlinux\n")
	if strings.Join(got, " ") != "x86_64_linux all" {
		t.Errorf("linux = %v", got)
	}
	if _, err := parseBottleTags(""); err == nil {
		t.Error("an empty answer was accepted")
	}
}

func TestBottleTagsAreAskedOnceAndFailuresRetried(t *testing.T) {
	fx, pv := newFixture(t)
	_, _ = pv.bottleTags(t.Context())
	_, _ = pv.bottleTags(t.Context())
	if n := fx.brewRuns.Load(); n != 1 {
		t.Errorf("brew ran %d times", n)
	}
	pv2 := &Previewer{Brew: func(context.Context, ...string) (string, error) { return "", errors.New("no ruby") }}
	if _, err := pv2.bottleTags(t.Context()); err == nil {
		t.Error("no error")
	}
	_, pv3 := newFixture(t)
	realBrew := pv3.Brew
	pv3.Brew = func(ctx context.Context, args ...string) (string, error) {
		if args[0] == "ruby" {
			return "", errors.New("no ruby")
		}
		return realBrew(ctx, args...)
	}
	got, err := pv3.Preview(t.Context(), []Target{{Name: "zbar"}}, Options{})
	if err != nil {
		t.Fatal(err)
	}
	z := item(t, got, "zbar")
	if z.Build != BuildUnknown || !strings.Contains(z.BuildReason, "no ruby") || z.Download.Known {
		t.Errorf("zbar without tags = %+v", z)
	}
}

func TestHumanBytesAndTotals(t *testing.T) {
	for n, want := range map[int64]string{0: "0 B", 999: "999 B", 1000: "1 KB", 324658: "324.7 KB", 169394130: "169.4 MB", 2_500_000_000: "2.5 GB", 999_950: "1 MB"} {
		if got := HumanBytes(n); got != want {
			t.Errorf("HumanBytes(%d) = %q, want %q", n, got, want)
		}
	}
	tot := total([]Item{{Download: known(10, "x")}, {Download: unknown("?")}, {AlreadyInstalled: true, Download: known(5, "x")}}, func(it Item) Bytes { return it.Download })
	if tot.Bytes != 10 || tot.Known != 1 || tot.Unknown != 1 || tot.Human != "10 B" {
		t.Errorf("total = %+v", tot)
	}
}

func TestNewPreviewerHasRealParts(t *testing.T) {
	p := New(func() bool { return false })
	if p.Brew == nil || p.Plan == nil || p.Scan == nil || p.Client == nil || p.lookupsOn() || len(p.RegistryHosts) != 1 || p.RegistryHosts[0] != "ghcr.io" {
		t.Errorf("New = %+v", p)
	}
	if !(&Previewer{}).lookupsOn() {
		t.Error("lookups default to on")
	}
}

func TestPreviewSaysWhichFormulaHasAHeadVersion(t *testing.T) {
	fx, pv := newFixture(t)
	fx.formulae["zbar"]["versions"] = map[string]any{"stable": "0.23.95", "head": "HEAD"}
	fx.formulae["liblqr"]["versions"] = map[string]any{"stable": "0.4.3", "head": nil}
	for name, want := range map[string]bool{"zbar": true, "liblqr": false} {
		got, err := pv.Preview(t.Context(), []Target{{Name: name}}, Options{})
		if err != nil {
			t.Fatal(err)
		}
		if it := item(t, got, name); it.HasHead != want {
			t.Errorf("%s HasHead = %v, want %v", name, it.HasHead, want)
		}
	}
}
