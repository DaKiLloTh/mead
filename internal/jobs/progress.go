package jobs

import (
	"regexp"
	"strconv"
	"strings"
)

// Progress is where a running brew job is, read from the lines it printed.
// Every field is best effort: brew's output is not an interface, so a line
// this file doesn't understand is ignored and the job simply shows no
// progress, as before.
type Progress struct {
	// Step is what brew is doing: "fetching", "downloading", "pouring",
	// "installing", "upgrading", "moving", "linking", "postinstall", "building",
	// "cleaning" or "uninstalling". Empty until a known line is seen.
	Step string `json:"step,omitempty"`
	// Package is the formula or cask the step is for.
	Package string `json:"package,omitempty"`
	// Index and Total are the package counter of an upgrade of several
	// ("3 of 12"). Zero when not known.
	Index int `json:"index,omitempty"`
	Total int `json:"total,omitempty"`
	// Percent is how much of a download is done, 0 to 100, or -1 when brew
	// printed no percentage (the bar is then indeterminate).
	Percent int `json:"percent"`
	// Speed is the download speed in bytes a second, or 0 when not known.
	Speed int64 `json:"speed,omitempty"`
}

// ProgressEvent is emitted when a running job's Progress changes.
type ProgressEvent struct {
	ID string `json:"id"`
	Progress
}

// NewProgress is the state before any line has been read.
func NewProgress() Progress { return Progress{Percent: -1} }

var (
	ansiRe = regexp.MustCompile(`\x1b\[[0-9;?]*[ -/]*[@-~]`)

	// "==> Upgrading 12 outdated packages:" (and "Would upgrade", for a dry run).
	upgradeAllRe = regexp.MustCompile(`^==> (?:Upgrading|Would upgrade) (\d+) outdated packages?:?`)
	// "==> Upgrading ripgrep" or "==> Upgrading ripgrep (2 of 5)".
	upgradingRe = regexp.MustCompile(`^==> Upgrading (?:Cask )?([\w@+./-]+)(?: \((\d+) of (\d+)\))?\s*$`)
	// "==> Installing ripgrep", "==> Installing Cask firefox", "==> Installing ripgrep dependency: pcre2 (10.45)".
	installingRe = regexp.MustCompile(`^==> (?:Re)?[Ii]nstalling (?:Cask |dependencies for )?([\w@+./-]+)`)
	// "==> Fetching downloads for: a and b", "==> Fetching ripgrep".
	fetchingRe = regexp.MustCompile(`^==> Fetching (?:downloads for: )?(.*)$`)
	pouringRe  = regexp.MustCompile(`^==> Pouring (\S+?)(?:--|\s|$)`)
	uninstRe   = regexp.MustCompile(`^==> Uninstalling (?:Cask )?([\w@+./-]+)`)
	// Cask steps that move the app into place.
	movingRe = regexp.MustCompile(`^==> (?:Moving|Backing up|Removing|Purging|Changing ownership) `)
	linkRe   = regexp.MustCompile(`^==> Linking `)
	postRe   = regexp.MustCompile(`(?i)^==> (?:Running )?post[-_ ]?install`)
	cleanRe  = regexp.MustCompile("(?i)^==> Running `?brew cleanup")
	// A source build runs the formula's own tools, which brew echoes as "==> make install".
	buildRe = regexp.MustCompile(`^==> (?:\./configure|configure|\./bootstrap|make|gmake|cmake|ninja|meson|cargo|go|python3?|pip3?|npm|gem|ruby|swift|bazel|autoreconf|\./|/\S+/(?:bin|libexec)/)\b`)

	// curl's --progress-bar: "######## 45.2%" or "100.0%".
	barRe = regexp.MustCompile(`(?:^|\s)#*\s*(\d{1,3})(?:\.\d)?%\s*$`)
	// The download queue's line: "⠋ Bottle ripgrep (14.1.1)   Downloading  1.2MB/  2.1MB".
	queueRe = regexp.MustCompile(`^\S+\s+(?:Bottle Manifest|Bottle|Formula|Cask|Resource|API)\s+(\S+).*\s(Downloading|Downloaded|Verifying|Pouring)\s+([\d.]+)\s?([KMGT]?B)\s*/\s*([\d.]+|-+)\s?([KMGT]?B|-*)`)
	// curl's default meter row (when not silent): the received percent and the average download speed.
	meterRe = regexp.MustCompile(`^\s*(\d{1,3})\s+\S+\s+(\d{1,3})\s+\S+\s+\d+\s+\d+\s+([\d.]+[kMGT]?)\s+\d+`)
)

// Next reads one more line of a job's output and returns the new progress and
// whether it changed. It never panics and never fails: anything it does not
// recognise leaves the progress as it was.
func (p Progress) Next(line string) (Progress, bool) {
	line = strings.TrimSpace(ansiRe.ReplaceAllString(line, ""))
	if line == "" {
		return p, false
	}
	n := p
	if m := upgradeAllRe.FindStringSubmatch(line); m != nil {
		if t, err := strconv.Atoi(m[1]); err == nil && t > 1 {
			n.Total, n.Index = t, 0
		}
	} else if m := upgradingRe.FindStringSubmatch(line); m != nil {
		n = n.stepTo("upgrading", m[1])
		if m[2] != "" {
			n.Index, _ = strconv.Atoi(m[2])
			n.Total, _ = strconv.Atoi(m[3])
		} else if n.Total > 0 {
			n.Index++
		}
	} else if m := fetchingRe.FindStringSubmatch(line); m != nil {
		n = n.stepTo("fetching", m[1])
	} else if strings.HasPrefix(line, "==> Downloading") {
		n = n.stepTo("downloading", n.Package)
	} else if m := pouringRe.FindStringSubmatch(line); m != nil {
		n = n.stepTo("pouring", pouredName(m[1], n.Package))
	} else if m := installingRe.FindStringSubmatch(line); m != nil {
		// A dependency line names another package: keep the one being installed.
		name := m[1]
		if strings.Contains(line, " dependency: ") || strings.Contains(line, "dependencies for") {
			name = n.Package
		}
		n = n.stepTo("installing", name)
	} else if m := uninstRe.FindStringSubmatch(line); m != nil {
		n = n.stepTo("uninstalling", m[1])
	} else if movingRe.MatchString(line) {
		n = n.stepTo("moving", n.Package)
	} else if linkRe.MatchString(line) {
		n = n.stepTo("linking", n.Package)
	} else if postRe.MatchString(line) {
		n = n.stepTo("postinstall", n.Package)
	} else if cleanRe.MatchString(line) {
		n = n.stepTo("cleaning", n.Package)
	} else if buildRe.MatchString(line) {
		n = n.stepTo("building", n.Package)
	} else if m := queueRe.FindStringSubmatch(line); m != nil {
		n = n.fromQueue(m)
	} else if m := meterRe.FindStringSubmatch(line); m != nil {
		n.Step = "downloading"
		n.Percent, _ = strconv.Atoi(m[2])
		n.Speed = curlRate(m[3])
	} else if m := barRe.FindStringSubmatch(line); m != nil && !strings.HasPrefix(line, "==>") {
		if v, err := strconv.Atoi(m[1]); err == nil && v >= 0 && v <= 100 {
			n.Step, n.Percent = "downloading", v
		}
	}
	return n, n != p
}

// stepTo moves to a new step. A new step has no download percentage until a
// download prints one, and keeps the package unless the line names another.
func (p Progress) stepTo(step, pkg string) Progress {
	p.Step = step
	if pkg = strings.TrimSpace(pkg); pkg != "" {
		p.Package = pkg
	}
	if step != "downloading" {
		p.Percent, p.Speed = -1, 0
	}
	return p
}

// pouredName finds the formula in a bottle file name such as
// "ripgrep--14.1.1.arm64_sequoia.bottle.tar.gz", which the line gives as one word.
func pouredName(word, fallback string) string {
	if i := strings.Index(word, "--"); i > 0 {
		return word[:i]
	}
	if fallback != "" {
		return fallback
	}
	return ""
}

func (p Progress) fromQueue(m []string) Progress {
	p.Step = "downloading"
	if m[2] == "Downloaded" {
		p.Percent = 100
	} else if m[2] == "Downloading" {
		got, err1 := strconv.ParseFloat(m[3], 64)
		total, err2 := strconv.ParseFloat(m[5], 64)
		if err1 == nil && err2 == nil && total > 0 {
			got *= unit(m[4])
			total *= unit(m[6])
			if v := int(got / total * 100); v >= 0 && v <= 100 {
				p.Percent = v
			}
		}
	}
	return p
}

func unit(u string) float64 {
	switch u {
	case "KB":
		return 1 << 10
	case "MB":
		return 1 << 20
	case "GB":
		return 1 << 30
	case "TB":
		return 1 << 40
	}
	return 1
}

// curlRate turns curl's "3412k" into bytes a second.
func curlRate(s string) int64 {
	mult := 1.0
	if n := len(s); n > 0 {
		switch s[n-1] {
		case 'k':
			mult, s = 1<<10, s[:n-1]
		case 'M':
			mult, s = 1<<20, s[:n-1]
		case 'G':
			mult, s = 1<<30, s[:n-1]
		case 'T':
			mult, s = 1<<40, s[:n-1]
		}
	}
	v, err := strconv.ParseFloat(s, 64)
	if err != nil || v < 0 {
		return 0
	}
	return int64(v * mult)
}

// DescribeProgress says in a short English line where a job is, such as
// "3 of 12: ripgrep, downloading 45% at 3.4 MB/s". Meadow's job_log uses it.
func DescribeProgress(p Progress) string {
	var b strings.Builder
	if p.Total > 0 && p.Index > 0 {
		b.WriteString(strconv.Itoa(p.Index) + " of " + strconv.Itoa(p.Total))
		if p.Package != "" {
			b.WriteString(": ")
		}
	}
	b.WriteString(p.Package)
	if p.Step != "" {
		if b.Len() > 0 {
			b.WriteString(", ")
		}
		b.WriteString(p.Step)
	}
	if p.Percent >= 0 {
		b.WriteString(" " + strconv.Itoa(p.Percent) + "%")
	}
	if p.Speed > 0 {
		b.WriteString(" at " + formatSpeed(p.Speed))
	}
	return b.String()
}

func formatSpeed(bps int64) string {
	switch {
	case bps >= 1<<20:
		return strconv.FormatFloat(float64(bps)/(1<<20), 'f', 1, 64) + " MB/s"
	case bps >= 1<<10:
		return strconv.FormatFloat(float64(bps)/(1<<10), 'f', 0, 64) + " KB/s"
	}
	return strconv.FormatInt(bps, 10) + " B/s"
}
