package brew

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

// What `brew verify` prints, from Homebrew's dev-cmd/verify.rb.
const verifyOutput = `Warning: Bottle for tag :arm64_golden_gate is unavailable.
==> jq--1.8.2.arm64_golden_gate.bottle.1.tar.gz has a valid attestation
==> node@24--24.11.1.arm64_golden_gate.bottle.tar.gz has a valid attestation
Error: Failed to verify bad--1.0.arm64_golden_gate.bottle.tar.gz with tag arm64_golden_gate due to error:

The attestation's subject does not match
the bottle's checksum.

Error: Failed to verify offline--2.0.arm64_golden_gate.bottle.tar.gz with tag arm64_golden_gate due to error:

The manifest that holds its attestation could not be fetched.
Warning: old--3.0.arm64_ventura.bottle.tar.gz has no attestation, which bottles for arm64_ventura do not need.
`

func TestParseVerify(t *testing.T) {
	got := parseVerify(verifyOutput)
	want := map[string]VerifyResult{
		"jq":      {Status: VerifyVerified},
		"node@24": {Status: VerifyVerified},
		"bad":     {Status: VerifyFailed, Reason: "The attestation's subject does not match the bottle's checksum."},
		"offline": {Status: VerifyUnreachable, Reason: "The manifest that holds its attestation could not be fetched."},
		"old":     {Status: VerifyUnchecked},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("parseVerify =\n%+v\nwant\n%+v", got, want)
	}
}

func TestParseVerifyKeepsTheWorstResult(t *testing.T) {
	out := "Error: Failed to verify x--1.a.bottle.tar.gz with tag a due to error:\n\nbroken\n" +
		"==> x--1.b.bottle.tar.gz has a valid attestation\n"
	if got := parseVerify(out)["x"]; got.Status != VerifyFailed {
		t.Errorf("x = %+v, want failed", got)
	}
}

func TestVerify(t *testing.T) {
	var asked []string
	restoreVerify(t)
	runVerify = func(_ context.Context, names []string) (string, error) {
		asked = names
		return verifyOutput, nil
	}
	pkgs := []BrewPackage{
		{Name: "jq", Version: "1.8.2", Tap: coreTap},
		{Name: "bad", Version: "1.0", Tap: coreTap},
		{Name: "fromsource", Version: "1", Tap: coreTap},
		{Name: "terraform", Version: "1.9", Tap: "hashicorp/tap"},
		{Name: "firefox", IsCask: true, Tap: "homebrew/cask"},
	}
	got, err := Verify(context.Background(), pkgs)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"jq", "bad", "fromsource"}; !reflect.DeepEqual(asked, want) {
		t.Errorf("verified %v, want only homebrew/core formulae %v", asked, want)
	}
	want := []VerifyResult{
		{Name: "bad", Version: "1.0", Status: VerifyFailed, Reason: "The attestation's subject does not match the bottle's checksum."},
		{Name: "fromsource", Version: "1", Status: VerifyUnchecked},
		{Name: "jq", Version: "1.8.2", Status: VerifyVerified},
		{Name: "terraform", Version: "1.9", Status: VerifyOtherTap},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("Verify =\n%+v\nwant\n%+v", got, want)
	}
}

func TestVerifyWithNothingFromCore(t *testing.T) {
	restoreVerify(t)
	runVerify = func(context.Context, []string) (string, error) { t.Fatal("ran brew verify"); return "", nil }
	got, err := Verify(context.Background(), []BrewPackage{{Name: "x", Tap: "me/tap"}})
	if err != nil || len(got) != 1 || got[0].Status != VerifyOtherTap {
		t.Errorf("Verify = %+v, %v", got, err)
	}
}

func TestVerifyError(t *testing.T) {
	restoreVerify(t)
	runVerify = func(context.Context, []string) (string, error) { return "", errors.New("no brew") }
	if _, err := Verify(context.Background(), []BrewPackage{{Name: "jq", Tap: coreTap}}); err == nil {
		t.Error("want the error")
	}
}

func restoreVerify(t *testing.T) {
	real := runVerify
	t.Cleanup(func() { runVerify = real })
}
