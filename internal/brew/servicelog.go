package brew

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"regexp"
	"strings"
)

// ServiceLog is the end of a service's log.
type ServiceLog struct {
	Text string `json:"text"`
	// Truncated is set when there's more before Text.
	Truncated bool `json:"truncated"`
}

// maxLogTail is how much of the end of a log is read. Logs can be gigabytes.
const maxLogTail = 128 * 1024

var errNoServiceLog = errors.New("this service doesn't keep a log")

// ReadServiceLog reads the end of a service's log, or of its error log. The
// path comes from Homebrew each time, so that no other file can be asked for.
func ReadServiceLog(ctx context.Context, name string, errorLog bool) (ServiceLog, error) {
	service, err := serviceInfo(ctx, name)
	if err != nil {
		return ServiceLog{}, err
	}
	if path := service.logFile(errorLog); path != "" {
		return readLogTail(path, maxLogTail)
	}
	if service.JournalUnit != "" {
		return readJournal(ctx, service.JournalUnit)
	}
	return ServiceLog{}, errNoServiceLog
}

// ServiceLogPath is the file ReadServiceLog reads.
func ServiceLogPath(ctx context.Context, name string, errorLog bool) (string, error) {
	service, err := serviceInfo(ctx, name)
	if err != nil {
		return "", err
	}
	if path := service.logFile(errorLog); path != "" {
		return path, nil
	}
	return "", errNoServiceLog
}

// ServiceFile is the plist or unit file Homebrew keeps for a service.
func ServiceFile(ctx context.Context, name string) (string, error) {
	service, err := serviceInfo(ctx, name)
	if err != nil {
		return "", err
	}
	if service.File == "" {
		return "", errors.New("this service has no file")
	}
	return service.File, nil
}

// ServiceKillArgs is the `brew services kill` command for a service. Kill
// stops the process but leaves the service registered to start at login.
func ServiceKillArgs(name string) ([]string, error) {
	if err := ValidName(name); err != nil {
		return nil, err
	}
	return []string{"services", "kill", name}, nil
}

// logFile is the error log or the normal one, or the other when only that
// one is set.
func (s Service) logFile(errorLog bool) string {
	if s.LogPath == "" || (errorLog && s.ErrorLogPath != "") {
		return s.ErrorLogPath
	}
	return s.LogPath
}

func serviceInfo(ctx context.Context, name string) (Service, error) {
	if err := ValidName(name); err != nil {
		return Service{}, err
	}
	services, err := Services(ctx)
	if err != nil {
		return Service{}, err
	}
	for _, s := range services {
		if s.Name == name {
			return s, nil
		}
	}
	return Service{}, errors.New("no service called " + name)
}

// readLogTail reads at most limit bytes from the end of a file, starting at a
// whole line. A file that isn't there yet is an empty log.
func readLogTail(path string, limit int64) (ServiceLog, error) {
	info, err := os.Stat(path)
	if errors.Is(err, os.ErrNotExist) {
		return ServiceLog{}, nil
	}
	if err != nil {
		return ServiceLog{}, err
	}
	if !info.Mode().IsRegular() { // such as /dev/null
		return ServiceLog{}, nil
	}
	f, err := os.Open(path)
	if err != nil {
		return ServiceLog{}, err
	}
	defer func() { _ = f.Close() }()
	start := max(info.Size()-limit, 0)
	data, err := io.ReadAll(io.NewSectionReader(f, start, limit))
	if err != nil {
		return ServiceLog{}, err
	}
	if start > 0 {
		if _, rest, found := bytes.Cut(data, []byte("\n")); found {
			data = rest
		}
	}
	return ServiceLog{Text: cleanLog(data), Truncated: start > 0}, nil
}

var logEscapes = regexp.MustCompile(`\x1b\[[0-9;?]*[ -/]*[@-~]`)

// cleanLog makes a log safe to show as plain text.
func cleanLog(data []byte) string {
	return logEscapes.ReplaceAllString(strings.ToValidUTF8(string(data), "\uFFFD"), "")
}

const journalLines = "500"

// readJournal reads the last lines a user service wrote to the systemd journal.
func readJournal(ctx context.Context, unit string) (ServiceLog, error) {
	path, err := lookPath("journalctl")
	if err != nil {
		return ServiceLog{}, errNoServiceLog
	}
	var stderr bytes.Buffer
	cmd := exec.CommandContext(ctx, path, "--user-unit="+unit, "--lines="+journalLines, "--no-pager", "--quiet", "--output=short-iso")
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		if msg := strings.TrimSpace(stderr.String()); msg != "" {
			return ServiceLog{}, errors.New(msg)
		}
		return ServiceLog{}, err
	}
	return ServiceLog{Text: cleanLog(out)}, nil
}
