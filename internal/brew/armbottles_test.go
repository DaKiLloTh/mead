package brew

import (
	"context"
	"testing"

	"mead/internal/platform"
)

var sequoiaArm = platform.Mac{Arch: "arm64", Major: 15, Version: "15.2"}

const bottlesBrew = `case "$1" in
info)
  shift
  case "$*" in
  *"--formula wget jq oldname nobottle")
    echo '{"formulae":[
      {"name":"wget","aliases":["gwget"],"oldnames":[],"bottle":{"stable":{"files":{"arm64_sequoia":{"cellar":":any"},"sonoma":{"cellar":":any"}}}}},
      {"name":"jq","bottle":{"stable":{"files":{"sonoma":{"cellar":":any"},"arm64_ventura":{"cellar":"/opt/homebrew/Cellar"}}}}},
      {"name":"newname","oldnames":["oldname"],"bottle":{"stable":{"files":{"all":{"cellar":":any_skip_relocation"}}}}},
      {"name":"nobottle","bottle":{}}
    ]}' ;;
  *"--formula nosuch") echo "Error: No available formula" >&2; exit 1 ;;
  *"--formula wget nosuch")  echo "Error: No available formula" >&2; exit 1 ;;
  *"--formula wget") echo '{"formulae":[{"name":"wget","bottle":{"stable":{"files":{"arm64_sequoia":{"cellar":":any"}}}}}]}' ;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
  esac ;;
*) echo "unexpected: $*" >&2; exit 1 ;;
esac
`

func TestBottleStates(t *testing.T) {
	fakeBrewScript(t, bottlesBrew)
	got, err := BottleStates(context.Background(), sequoiaArm, []string{"wget", "jq", "oldname", "nobottle", "bad name"})
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{
		"wget": BottleYes, "gwget": BottleYes,
		// An Intel-only bottle or one for an older macOS with a fixed cellar doesn't count.
		"jq":       BottleSource,
		"newname":  BottleYes,
		"oldname":  BottleYes,
		"nobottle": BottleSource,
	}
	if len(got) != len(want) {
		t.Fatalf("got %v", got)
	}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s = %q, want %q", k, got[k], v)
		}
	}
}

func TestBottleStatesAsksAloneWhenOneNameFails(t *testing.T) {
	fakeBrewScript(t, bottlesBrew)
	got, err := BottleStates(context.Background(), sequoiaArm, []string{"wget", "nosuch"})
	if err != nil {
		t.Fatal(err)
	}
	if got["wget"] != BottleYes {
		t.Errorf("wget = %q", got["wget"])
	}
	if _, ok := got["nosuch"]; ok {
		t.Errorf("an unknown formula has an answer: %v", got)
	}
}

func TestBottleStatesNothingToAsk(t *testing.T) {
	fakeBrewScript(t, "exit 1")
	got, err := BottleStates(context.Background(), sequoiaArm, nil)
	if err != nil || len(got) != 0 {
		t.Errorf("got %v, %v", got, err)
	}
}

func TestMergeBottleStatesIgnoresJunk(t *testing.T) {
	out := map[string]string{}
	mergeBottleStates(out, sequoiaArm, []byte("not json"))
	if len(out) != 0 {
		t.Errorf("out = %v", out)
	}
}
