package vulnwatch

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/security"
	"mead/internal/store"
)

type rig struct {
	w       *Watcher
	st      *store.Store
	now     time.Time
	away    bool
	results []security.VulnResult
	scanErr error
	scans   int
}

func newRig(t *testing.T) *rig {
	t.Helper()
	r := &rig{st: store.NewInMemory(), now: time.Date(2026, 12, 27, 9, 0, 0, 0, time.UTC), away: true}
	r.w = &Watcher{
		Settings:  r.st.VulnWatch,
		Installed: func(context.Context) ([]brew.BrewPackage, error) { return nil, nil },
		Scan: func(context.Context, []brew.BrewPackage) ([]security.VulnResult, error) {
			r.scans++
			return r.results, r.scanErr
		},
		Note:    r.st.NoteAdvisories,
		Checked: r.st.NoteVulnChecked,
		Away:    func() bool { return r.away },
		Now:     func() time.Time { return r.now },
	}
	return r
}

func vuln(id string, sev security.VulnSeverity) security.Vulnerability {
	return security.Vulnerability{ID: id, Severity: sev}
}

func pkg(name string, open ...security.Vulnerability) security.VulnResult {
	return security.VulnResult{Name: name, Version: "1", Open: open, Patched: []security.Vulnerability{}}
}

func (r *rig) check(t *testing.T) ([]Finding, bool) {
	t.Helper()
	found, ran, err := r.w.Check(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	return found, ran
}

func TestOffDoesNothing(t *testing.T) {
	r := newRig(t)
	r.results = []security.VulnResult{pkg("wget", vuln("A", "high"))}
	if _, ran := r.check(t); ran || r.scans != 0 {
		t.Errorf("ran = %v, scans = %d with the watch off", ran, r.scans)
	}
}

func TestFirstCheckOnlyNotesWhatIsThere(t *testing.T) {
	r := newRig(t)
	_ = r.st.SetVulnWatch(true, 24)
	r.results = []security.VulnResult{pkg("wget", vuln("A", "high"))}
	found, ran := r.check(t)
	if !ran || len(found) != 0 {
		t.Fatalf("first check: ran = %v, found = %v", ran, found)
	}
	// A day later, one new advisory on wget and one on a new package.
	r.now = r.now.Add(25 * time.Hour)
	r.results = []security.VulnResult{
		pkg("wget", vuln("A", "high"), vuln("B", "critical"), vuln("C", "low")),
		pkg("curl", vuln("D", "medium")),
	}
	found, _ = r.check(t)
	want := []Finding{
		{Name: "wget", Severity: "critical", IDs: []string{"B", "C"}},
		{Name: "curl", Severity: "medium", IDs: []string{"D"}},
	}
	if !reflect.DeepEqual(found, want) {
		t.Errorf("found = %+v, want %+v", found, want)
	}
	// Each advisory is told about once.
	r.now = r.now.Add(25 * time.Hour)
	if found, ran := r.check(t); !ran || len(found) != 0 {
		t.Errorf("third check: ran = %v, found = %v", ran, found)
	}
}

func TestInterval(t *testing.T) {
	r := newRig(t)
	_ = r.st.SetVulnWatch(true, 12)
	r.check(t)
	r.now = r.now.Add(11 * time.Hour)
	if _, ran := r.check(t); ran {
		t.Error("checked again before 12 hours")
	}
	r.now = r.now.Add(time.Hour)
	if _, ran := r.check(t); !ran {
		t.Error("did not check after 12 hours")
	}
}

func TestWaitsUntilTheUserIsAway(t *testing.T) {
	r := newRig(t)
	_ = r.st.SetVulnWatch(true, 24)
	r.away = false
	if _, ran := r.check(t); ran || r.scans != 0 {
		t.Error("checked while the user was in mead")
	}
	r.away = true
	if _, ran := r.check(t); !ran {
		t.Error("did not check once the user was away")
	}
}

func TestFailedScanKeepsWhatWasSeen(t *testing.T) {
	r := newRig(t)
	_ = r.st.SetVulnWatch(true, 24)
	r.results = []security.VulnResult{pkg("wget", vuln("A", "high"))}
	r.check(t)
	r.now = r.now.Add(25 * time.Hour)

	// Offline: every package reports an error.
	bad := pkg("wget")
	bad.Error = "no network"
	r.results = []security.VulnResult{bad}
	if _, ran := r.check(t); ran {
		t.Error("a scan that checked nothing counted as a check")
	}
	// The error stays due, and A is still known when the network is back.
	r.results = []security.VulnResult{pkg("wget", vuln("A", "high"))}
	if found, ran := r.check(t); !ran || len(found) != 0 {
		t.Errorf("after the outage: ran = %v, found = %v", ran, found)
	}

	r.now = r.now.Add(25 * time.Hour)
	r.scanErr = errors.New("boom")
	if _, ran, err := r.w.Check(t.Context()); ran || err == nil {
		t.Errorf("scan error: ran = %v, err = %v", ran, err)
	}
}

func TestTurningOnAgainStartsAfresh(t *testing.T) {
	r := newRig(t)
	_ = r.st.SetVulnWatch(true, 24)
	r.check(t)
	_ = r.st.SetVulnWatch(false, 24)
	r.results = []security.VulnResult{pkg("wget", vuln("A", "high"))}
	_ = r.st.SetVulnWatch(true, 24)
	if found, ran := r.check(t); !ran || len(found) != 0 {
		t.Errorf("after turning on: ran = %v, found = %v", ran, found)
	}
}
