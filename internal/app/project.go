package app

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/brew"
	"mead/internal/dryrun"
	"mead/internal/installpreview"
	"mead/internal/projectscan"
	"mead/internal/store"
)

// ProjectDroppedEvent is the event the window listens to, for a folder dropped
// on the Meadow panel.
const ProjectDroppedEvent = "project:dropped"

// maxProjectTools is the most tools one project install takes.
const maxProjectTools = 30

// projectSource is where project plans look at this Mac. Tests replace it.
func (a *App) projectSource() projectscan.Source {
	if a.projectSrc != nil {
		return *a.projectSrc
	}
	return projectscan.Source{}
}

// ScanProject reads a project folder's well-known manifest files (at the top
// and one folder down) and works out which tools it needs and what this Mac
// already has. It opens nothing else: never .env files, keys, files over
// 256 KB or links, and the plan lists exactly what it read and left alone. It
// changes nothing.
func (a *App) ScanProject(path string) (*projectscan.Plan, error) {
	return projectscan.Load(a.previewContext(), expandHome(path), a.projectSource())
}

// expandHome turns ~/Code/app into a full path.
func expandHome(path string) string {
	path = strings.TrimSpace(path)
	if path == "~" || strings.HasPrefix(path, "~/") {
		if home, err := os.UserHomeDir(); err == nil {
			return filepath.Join(home, strings.TrimPrefix(path, "~"))
		}
	}
	return path
}

// PickProjectFolder shows the system's folder chooser. It returns "" if the
// user cancels.
func (a *App) PickProjectFolder() (string, error) {
	return askOpenFolder("Choose a project folder")
}

// PreviewProject works out what installing the ticked tools would do: sizes,
// where each is from and whether Homebrew trusts it. It installs nothing. A
// newer one replaces one still running.
func (a *App) PreviewProject(names []string) (*installpreview.Preview, error) {
	if len(names) == 0 || len(names) > maxProjectTools {
		return nil, fmt.Errorf("give 1 to %d tools", maxProjectTools)
	}
	targets := make([]installpreview.Target, len(names))
	for i, n := range names {
		if err := projectFormula(n); err != nil {
			return nil, err
		}
		targets[i] = installpreview.Target{Name: n}
	}
	ctx, done := a.installPreview.start(a.previewContext())
	defer done()
	ctx, cancel := context.WithTimeout(ctx, installPreviewTimeout)
	defer cancel()
	return a.installPreviewer().Preview(ctx, targets, installpreview.Options{})
}

// projectFormula checks a name from the window. A package from another tap
// would make Homebrew add the tap, so only plain names are taken.
func projectFormula(name string) error {
	if err := brew.ValidName(name); err != nil {
		return err
	}
	if strings.Contains(name, "/") {
		return fmt.Errorf("%q is from another tap, which this doesn't install", name)
	}
	return nil
}

// InstallProject installs the formulae the person ticked, in one brew install
// job, and records each in History. With writeBrewfile it also writes a
// Brewfile of them into the project, unless the project has one. Only the
// card's Install button calls it, which is the person's approval.
func (a *App) InstallProject(path string, names []string, writeBrewfile bool) string {
	title := "Set up " + filepath.Base(path)
	if len(names) == 0 || len(names) > maxProjectTools {
		return a.job().Fail(title, fmt.Sprintf("choose 1 to %d tools", maxProjectTools))
	}
	for _, n := range names {
		if err := projectFormula(n); err != nil {
			return a.job().Fail(title, err.Error())
		}
	}
	if writeBrewfile {
		if err := writeProjectBrewfile(expandHome(path), names); err != nil {
			return a.job().Fail(title, err.Error())
		}
	}
	args := append([]string{"install", "--formula"}, names...)
	return a.job().StartTracked(title+": "+strings.Join(names, ", "), func(success bool) {
		for _, n := range names {
			a.store.AppendHistory(store.HistoryEntry{Time: time.Now().Format(time.RFC3339), Action: "install", Name: n, Success: success})
		}
	}, args...)
}

// writeProjectBrewfile writes a Brewfile for the formulae into the project
// folder. It never replaces one.
func writeProjectBrewfile(dir string, names []string) error {
	info, err := os.Stat(dir)
	if err != nil || !info.IsDir() {
		return errors.New("the project folder isn't there any more")
	}
	file := filepath.Join(dir, "Brewfile")
	if dryrun.Skip("write " + file) {
		return nil
	}
	f, err := os.OpenFile(file, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		if os.IsExist(err) {
			return errors.New("this project already has a Brewfile, so mead left it alone")
		}
		return err
	}
	defer f.Close()
	_, err = f.WriteString(projectscan.Brewfile(filepath.Base(dir), names))
	return err
}

// droppedProject is the folder for what was dropped on the panel: the first
// folder, or the folder of the first file.
func droppedProject(files []string) string {
	for _, f := range files {
		info, err := os.Stat(f)
		if err != nil {
			continue
		}
		if info.IsDir() {
			return f
		}
		return filepath.Dir(f)
	}
	return ""
}

// onFilesDropped tells the window about a folder dropped on the Meadow panel.
func (a *App) onFilesDropped(files []string) {
	dir := droppedProject(files)
	if dir == "" {
		return
	}
	log.Println("project folder dropped")
	if app := application.Get(); app != nil {
		app.Event.Emit(ProjectDroppedEvent, dir)
	}
}
