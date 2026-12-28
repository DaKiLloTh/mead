package app

import (
	"context"
	"errors"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/installpreview"
	"mead/internal/security"
	"mead/internal/store"
)

// previewApp is an App whose previews come from fakes, so nothing runs brew or
// reaches the network.
func previewApp(t *testing.T) (*App, *installpreview.Previewer) {
	t.Helper()
	pv := &installpreview.Previewer{
		Brew: func(_ context.Context, args ...string) (string, error) {
			switch args[0] {
			case "trust":
				return `{"taps":[],"formulae":[],"casks":[]}`, nil
			case "ruby":
				return "arm64_tahoe\narm64\ntahoe\ntahoe\n", nil
			}
			return `{"formulae":[{"name":"zbar","full_name":"zbar","tap":"homebrew/core","versions":{"stable":"1.0"},"bottle":{"stable":{"files":{}}}}],"casks":[]}`, nil
		},
		Plan: func(context.Context, []string, []string) (brew.InstallPlan, error) {
			return brew.InstallPlan{Packages: []brew.PlannedInstall{{Name: "zbar", Size: "1.5MB"}}}, nil
		},
		Scan: func(_ context.Context, pkgs []brew.BrewPackage) ([]security.VulnResult, error) {
			return []security.VulnResult{{Name: pkgs[0].Name, Open: []security.Vulnerability{{ID: "CVE-1", Severity: security.VulnSeverityHigh}}}}, nil
		},
	}
	return &App{store: store.NewInMemory(), previewer: pv}, pv
}

func TestPreviewInstallThroughTheApp(t *testing.T) {
	a, _ := previewApp(t)
	got, err := a.PreviewInstall("zbar", false)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Items) != 1 || got.Items[0].Name != "zbar" || got.Items[0].Build != installpreview.BuildSource {
		t.Fatalf("items = %+v", got.Items)
	}
	// brew's own size stands in for a download that can't be looked up, and the
	// vulnerability check comes separately.
	if z := got.Items[0]; !z.Download.Known || z.Download.Bytes != 1500000 || z.Vulns.State != installpreview.VulnsPending {
		t.Errorf("zbar = %+v", z)
	}
	if _, err := a.PreviewInstall("--force", false); err == nil {
		t.Error("took a flag as a name")
	}
}

func TestPreviewInstallVulnsThroughTheApp(t *testing.T) {
	a, _ := previewApp(t)
	got, err := a.PreviewInstallVulns([]string{"zbar"})
	if err != nil || got["zbar"].Open != 1 || got["zbar"].Highest != "high" {
		t.Errorf("got %+v, %v", got, err)
	}
	if _, err := a.PreviewInstallVulns(nil); err == nil {
		t.Error("an empty list was checked")
	}
	if _, err := a.PreviewInstallVulns(make([]string, 51)); err == nil {
		t.Error("a long list was checked")
	}
}

func TestANewInstallPreviewReplacesOneStillRunning(t *testing.T) {
	a, pv := previewApp(t)
	started := make(chan struct{})
	pv.Plan = func(ctx context.Context, f, _ []string) (brew.InstallPlan, error) {
		if f[0] == "slow" {
			close(started)
			<-ctx.Done()
			return brew.InstallPlan{}, ctx.Err()
		}
		return brew.InstallPlan{Packages: []brew.PlannedInstall{{Name: "zbar"}}}, nil
	}
	errs := make(chan error, 1)
	go func() {
		_, err := a.PreviewInstall("slow", false)
		errs <- err
	}()
	<-started
	if _, err := a.PreviewInstall("zbar", false); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-errs:
		if err == nil {
			t.Error("the replaced preview finished as if nothing happened")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the replaced preview kept running")
	}
}

func TestCancelInstallPreview(t *testing.T) {
	a, pv := previewApp(t)
	started := make(chan struct{})
	pv.Plan = func(ctx context.Context, _, _ []string) (brew.InstallPlan, error) {
		close(started)
		<-ctx.Done()
		return brew.InstallPlan{}, errors.New("stopped")
	}
	errs := make(chan error, 1)
	go func() {
		_, err := a.PreviewInstall("zbar", false)
		errs <- err
	}()
	<-started
	a.CancelInstallPreview()
	select {
	case err := <-errs:
		if err == nil {
			t.Error("a cancelled preview gave an answer")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("cancelling didn't stop it")
	}
	a.CancelInstallPreview() // nothing running is fine
}

func TestPreviewLookupsSetting(t *testing.T) {
	a := &App{store: store.NewInMemory()}
	if !a.PreviewLookupsEnabled() {
		t.Fatal("lookups start on")
	}
	if err := a.SetPreviewLookupsEnabled(false); err != nil || a.PreviewLookupsEnabled() {
		t.Fatalf("turning off: %v", err)
	}
	// The preview follows the setting when the app changes it.
	pv := a.installPreviewer()
	if pv.Lookups == nil || pv.Lookups() {
		t.Error("the previewer ignores the setting")
	}
	_ = a.SetPreviewLookupsEnabled(true)
	if !pv.Lookups() {
		t.Error("the previewer didn't follow the setting back on")
	}
}
