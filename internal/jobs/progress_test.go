package jobs

import (
	"math/rand"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

var lineBreak = regexp.MustCompile(`[\r\n]+`)

// play feeds a captured output file through Next, as the job's output pipe
// does (it splits on both \n and \r), and returns every progress it passed through.
func play(t *testing.T, file string) []Progress {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", file))
	if err != nil {
		t.Fatal(err)
	}
	p := NewProgress()
	var seen []Progress
	for _, line := range lineBreak.Split(string(b), -1) {
		var changed bool
		if p, changed = p.Next(line); changed {
			seen = append(seen, p)
		}
	}
	return seen
}

func steps(seen []Progress) []string {
	var out []string
	for _, p := range seen {
		if len(out) == 0 || out[len(out)-1] != p.Step {
			out = append(out, p.Step)
		}
	}
	return out
}

// The output files are what brew 7 prints when its output is not a terminal,
// which is how mead runs it. Their line formats come from Homebrew's source
// (download_queue/progress.rb, formula_installer.rb, cask/upgrade.rb).
func TestProgressBottleInstall(t *testing.T) {
	seen := play(t, "bottle_install.txt")
	if got, want := steps(seen), []string{"fetching", "downloading", "installing", "pouring"}; !slices.Equal(got, want) {
		t.Fatalf("steps = %v, want %v", got, want)
	}
	last := seen[len(seen)-1]
	if last.Package != "ripgrep" || last.Percent != -1 {
		t.Errorf("last = %+v", last)
	}
}

func TestProgressLiveDownloadPercent(t *testing.T) {
	seen := play(t, "bottle_download_live.txt")
	last := seen[len(seen)-1]
	if last.Step != "downloading" || last.Percent < 45 || last.Percent > 55 {
		t.Errorf("last = %+v, want about 50%% downloading", last)
	}
	// A finished download reads as 100.
	if got := seen[2]; got.Percent != 100 {
		t.Errorf("a Downloaded line gave %+v", got)
	}
}

func TestProgressCaskUpgrade(t *testing.T) {
	seen := play(t, "cask_upgrade.txt")
	if got, want := steps(seen), []string{"upgrading", "downloading", "moving"}; !slices.Equal(got, want) {
		t.Fatalf("steps = %v, want %v", got, want)
	}
	for _, p := range seen {
		if p.Step == "downloading" && p.Percent == 100 {
			return
		}
	}
	t.Error("never saw the 100.0% bar")
}

func TestProgressCurlBarWithCarriageReturns(t *testing.T) {
	seen := play(t, "cask_download_partial.txt")
	last := seen[len(seen)-1]
	if last.Step != "downloading" || last.Percent != 44 {
		t.Errorf("last = %+v", last)
	}
}

func TestProgressUpgradeAllCountsPackages(t *testing.T) {
	seen := play(t, "upgrade_all.txt")
	var order []string
	for _, p := range seen {
		if p.Step == "upgrading" && p.Total == 3 {
			order = append(order, p.Package+":"+string(rune('0'+p.Index)))
		}
	}
	if want := []string{"fd:1", "jq:2", "ripgrep:3"}; !slices.Equal(order, want) {
		t.Errorf("counter = %v, want %v", order, want)
	}
	last := seen[len(seen)-1]
	if last.Index != 3 || last.Total != 3 {
		t.Errorf("last = %+v", last)
	}
	// "Running brew cleanup" is a step of its own.
	if !slices.Contains(steps(seen), "cleaning") {
		t.Errorf("steps = %v", steps(seen))
	}
}

func TestProgressCaskLinking(t *testing.T) {
	p, _ := Progress{Step: "moving", Package: "firefox", Percent: -1}.Next("==> Linking Binary 'firefox' to '/opt/homebrew/bin/firefox'")
	if p.Step != "linking" || p.Package != "firefox" {
		t.Errorf("got %+v", p)
	}
}

func TestProgressUpgradeNamesItsOwnCount(t *testing.T) {
	p, _ := NewProgress().Next("==> Upgrading ripgrep (2 of 5)")
	if p.Index != 2 || p.Total != 5 || p.Package != "ripgrep" {
		t.Errorf("got %+v", p)
	}
}

func TestProgressSourceBuild(t *testing.T) {
	seen := play(t, "source_build.txt")
	if got, want := steps(seen), []string{"fetching", "downloading", "installing", "building", "postinstall"}; !slices.Equal(got, want) {
		t.Fatalf("steps = %v, want %v", got, want)
	}
	if seen[len(seen)-1].Package != "somelib" {
		t.Errorf("last = %+v", seen[len(seen)-1])
	}
}

// A job stopped part way keeps what it knew: the strip shows where it was.
func TestProgressCancelledMidDownload(t *testing.T) {
	seen := play(t, "cancelled_mid_download.txt")
	last := seen[len(seen)-1]
	if last.Step != "downloading" || last.Percent != 15 {
		t.Errorf("last = %+v", last)
	}
}

func TestProgressCurlMeterGivesSpeed(t *testing.T) {
	seen := play(t, "curl_meter.txt")
	last := seen[len(seen)-1]
	if last.Percent != 100 || last.Speed != 3500<<10 {
		t.Errorf("last = %+v", last)
	}
	if got := DescribeProgress(last); got != "downloading 100% at 3.4 MB/s" {
		t.Errorf("described as %q", got)
	}
}

// A brew format nobody has seen leaves the progress alone, so the job shows
// just its output, as it did before progress existed.
func TestProgressIgnoresUnknownFormats(t *testing.T) {
	if seen := play(t, "future_format.txt"); len(seen) != 0 {
		t.Errorf("understood unknown lines: %+v", seen)
	}
}

func TestProgressSurvivesGarbage(t *testing.T) {
	r := rand.New(rand.NewSource(1))
	alphabet := []string{"==> ", "Upgrading ", "Downloading", "%", "#", "100", ".", " of ", "(", ")", "\x1b[0m", "\u00e9", "Pouring ", "--", "99999999999999999999", "-1", "\x00", "KB/", "Bottle "}
	p := NewProgress()
	for range 20000 {
		var b strings.Builder
		for range r.Intn(8) {
			b.WriteString(alphabet[r.Intn(len(alphabet))])
		}
		var changed bool
		p, changed = p.Next(b.String())
		_ = changed
		if p.Percent < -1 || p.Percent > 100 || p.Index < 0 || p.Total < 0 {
			t.Fatalf("out of range after %q: %+v", b.String(), p)
		}
	}
}

func TestProgressNeverGoesOutOfRange(t *testing.T) {
	p, _ := NewProgress().Next("##### 250.0%")
	if p.Percent != -1 || p.Step != "" {
		t.Errorf("accepted 250%%: %+v", p)
	}
	p, _ = NewProgress().Next("⠋ Bottle x (1)  Downloading  9.9GB/  1.0KB")
	if p.Percent != -1 {
		t.Errorf("accepted more than the total: %+v", p)
	}
}

func TestDescribeProgress(t *testing.T) {
	cases := []struct {
		p    Progress
		want string
	}{
		{Progress{Percent: -1}, ""},
		{Progress{Step: "pouring", Package: "fd", Percent: -1}, "fd, pouring"},
		{Progress{Step: "downloading", Package: "ripgrep", Index: 3, Total: 12, Percent: 45, Speed: 900}, "3 of 12: ripgrep, downloading 45% at 900 B/s"},
		{Progress{Step: "downloading", Percent: 3, Speed: 5 << 10}, "downloading 3% at 5 KB/s"},
	}
	for _, c := range cases {
		if got := DescribeProgress(c.p); got != c.want {
			t.Errorf("%+v = %q, want %q", c.p, got, c.want)
		}
	}
}
