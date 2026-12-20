package brew

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

// What `brew linkage --test` prints, from Homebrew's linkage_checker.rb.
const linkageOutput = `==> Checking jq linkage
==> Checking ffmpeg linkage
Missing libraries:
  /opt/homebrew/opt/x265/lib/libx265.215.dylib
  /opt/homebrew/opt/libvpx/lib/libvpx.9.dylib
Undeclared dependencies with linkage:
  zimg
==> Checking imagemagick linkage
Broken dependencies:
  /opt/homebrew/opt/little-cms2/lib/liblcms2.2.dylib (little-cms2)
==> Checking wget linkage
Indirect dependencies with linkage:
  openssl@3
`

func TestParseLinkage(t *testing.T) {
	want := []BrokenPackage{
		{Name: "ffmpeg", Missing: []string{"/opt/homebrew/opt/x265/lib/libx265.215.dylib", "/opt/homebrew/opt/libvpx/lib/libvpx.9.dylib"}},
		{Name: "imagemagick", Missing: []string{"/opt/homebrew/opt/little-cms2/lib/liblcms2.2.dylib (little-cms2)"}},
	}
	if got := parseLinkage(linkageOutput, ""); !reflect.DeepEqual(got, want) {
		t.Errorf("parseLinkage =\n%+v\nwant\n%+v", got, want)
	}
}

func TestParseLinkageNothingBroken(t *testing.T) {
	if got := parseLinkage("==> Checking jq linkage\n==> Checking git linkage\n", ""); len(got) != 0 {
		t.Errorf("parseLinkage = %+v, want nothing", got)
	}
}

func TestBrokenPackagesNamesASingleFormula(t *testing.T) {
	real := runLinkage
	t.Cleanup(func() { runLinkage = real })
	var asked []string
	runLinkage = func(_ context.Context, names []string) (string, error) {
		asked = names
		return "Missing libraries:\n  /opt/homebrew/opt/x/lib/libx.dylib\n", nil
	}
	got, err := BrokenPackages(context.Background(), []string{"ffmpeg"})
	want := []BrokenPackage{{Name: "ffmpeg", Missing: []string{"/opt/homebrew/opt/x/lib/libx.dylib"}}}
	if err != nil || !reflect.DeepEqual(got, want) || !reflect.DeepEqual(asked, []string{"ffmpeg"}) {
		t.Errorf("BrokenPackages = %+v, %v (asked %v)", got, err, asked)
	}
}

func TestBrokenPackagesErrors(t *testing.T) {
	real := runLinkage
	t.Cleanup(func() { runLinkage = real })
	runLinkage = func(context.Context, []string) (string, error) { return "", errors.New("no brew") }
	if _, err := BrokenPackages(context.Background(), nil); err == nil {
		t.Error("want brew's error")
	}
	if _, err := BrokenPackages(context.Background(), []string{"--force"}); err == nil {
		t.Error("want a bad name refused")
	}
}
