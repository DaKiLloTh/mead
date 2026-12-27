package brew

import (
	"context"
	"testing"
)

// A fake brew that lists a few names and answers `info` for them.
const availabilityBrew = `case "$1" in
formulae) printf 'wget\njq\n' ;;
casks) printf 'firefox\nintel-app\n' ;;
info)
  shift
  case "$*" in
  *"--formula wget jq"*) echo '{"formulae":[{"name":"wget"},{"name":"jq","disabled":true}],"casks":[]}' ;;
  *"--formula oldname"*) echo '{"formulae":[{"name":"newname"}],"casks":[]}' ;;
  *"--formula nosuch"*) echo "Error: No available formula or cask with the name nosuch" >&2; exit 1 ;;
  *"--cask firefox intel-app"*) echo '{"formulae":[],"casks":[{"token":"firefox"},{"token":"intel-app","depends_on":{"arch":["x86_64"]}}]}' ;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
  esac ;;
*) echo "unexpected: $*" >&2; exit 1 ;;
esac
`

func TestCheckAvailabilityAsksBrew(t *testing.T) {
	fakeBrewScript(t, availabilityBrew)
	got, err := CheckAvailability(context.Background(), []string{"wget", "jq", "oldname", "nosuch", "bad name"}, []string{"firefox", "intel-app"})
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]PackageAvailability{
		"formula:wget":    {},
		"formula:jq":      {Disabled: true},
		"formula:oldname": {}, // found under its new name, so it installs
		"formula:newname": {},
		"formula:nosuch":  {Missing: true},
		"cask:firefox":    {},
		"cask:intel-app":  {NeedsArch: "x86_64"},
	}
	if len(got) != len(want) {
		t.Fatalf("got %+v", got)
	}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s = %+v, want %+v", k, got[k], v)
		}
	}
}

func TestCheckAvailabilityPassesBrewErrors(t *testing.T) {
	fakeBrewScript(t, "echo 'brew broke' >&2; exit 1")
	if _, err := CheckAvailability(context.Background(), []string{"wget"}, nil); err == nil {
		t.Error("a failing brew gave an answer")
	}
	// Nothing to ask means brew isn't run.
	fakeBrewScript(t, "exit 1")
	if got, err := CheckAvailability(context.Background(), nil, nil); err != nil || len(got) != 0 {
		t.Errorf("got %v, %v", got, err)
	}
}
