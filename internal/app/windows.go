package app

import (
	"net/url"
	"os"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"mead/internal/toolbar"
)

// MainWindow is the name of mead's main window. The others are named after what
// they show, so asking for one that's already open can find it.
const MainWindow = "main"

const settingsWindow = "settings"

// PageURL is the address a window loads. The language, text size and other
// choices kept in local storage belong to the address they were saved from, and
// mead 2.4 and earlier used wails://wails, where Wails 3 uses wails://localhost.
// `wails3 dev` has a Vite server, and needs Wails' own address to reach it.
func PageURL(devServer string, query url.Values) string {
	page := "wails://wails/"
	if devServer != "" {
		page = "/"
	}
	if len(query) > 0 {
		page += "?" + query.Encode()
	}
	return page
}

// packageQuery is what the page needs to show one package in its own window.
// frontend/src/lib/thisWindow.ts reads it.
func packageQuery(name string, isCask bool) url.Values {
	query := url.Values{"window": {"package"}, "name": {name}}
	if isCask {
		query.Set("cask", "1")
	}
	return query
}

// packageWindow is the name of a package's window.
func packageWindow(name string, isCask bool) string {
	if isCask {
		return "package:cask:" + name
	}
	return "package:formula:" + name
}

// OpenSettingsWindow opens Settings in its own window, or brings it to the front.
func (a *App) OpenSettingsWindow(title string) {
	openWindow(settingsWindow, title, 672, 760, url.Values{"window": {settingsWindow}})
}

// OpenPackageWindow opens a package's details in their own window, or brings
// them to the front.
func (a *App) OpenPackageWindow(name string, isCask bool) {
	openWindow(packageWindow(name, isCask), name, 760, 700, packageQuery(name, isCask))
}

func openWindow(name, title string, width, height int, query url.Values) {
	windows := application.Get().Window
	if open, ok := windows.GetByName(name); ok {
		open.Restore()
		open.Focus()
		return
	}
	options := application.WebviewWindowOptions{
		Name:      name,
		Title:     title,
		URL:       PageURL(os.Getenv("FRONTEND_DEVSERVER_URL"), query),
		Width:     width,
		Height:    height,
		MinWidth:  560,
		MinHeight: 420,
		// The page's own colour runs up behind the title and window buttons, so
		// SmallWindow.tsx leaves room for them.
		Mac: application.MacWindow{
			TitleBar: application.MacTitleBar{AppearsTransparent: true, FullSizeContent: true},
			Backdrop: application.MacBackdropTranslucent,
		},
	}
	// Each new window goes a little down and right of the last, so they don't
	// hide each other.
	if main, ok := windows.GetByName(MainWindow); ok {
		x, y := main.Position()
		step := 40 * ((len(windows.GetAll())-1)%8 + 1)
		options.InitialPosition = application.WindowXY
		options.X, options.Y = x+step, y+step
	}
	windows.NewWithOptions(options)
}

// closeOtherWindows closes everything but the main window.
func closeOtherWindows() {
	for _, window := range application.Get().Window.GetAll() {
		if window.Name() != MainWindow {
			window.Close()
		}
	}
}

// windowState is what openMain and mainClosing need to remember.
type windowState struct {
	mu sync.Mutex
	// dockHidden is true while mead is out of the Dock, with only its menu bar
	// item showing.
	dockHidden bool
}

func (a *App) setDockHidden(hidden bool) {
	a.window.mu.Lock()
	defer a.window.mu.Unlock()
	if a.window.dockHidden != hidden {
		a.window.dockHidden = hidden
		showDockIcon(!hidden)
	}
}

func (a *App) isDockHidden() bool {
	a.window.mu.Lock()
	defer a.window.mu.Unlock()
	return a.window.dockHidden
}

// mainWindow is nil while mead's main window is closed.
func mainWindow() application.Window {
	window, ok := application.Get().Window.GetByName(MainWindow)
	if !ok {
		return nil
	}
	return window
}

// titleBar lets the sidebar run up behind the window buttons. mead puts its own
// items in the toolbar (see internal/toolbar), and they stay in full screen.
func titleBar() application.MacTitleBar {
	bar := application.MacTitleBarHiddenInset
	bar.ShowToolbarWhenFullscreen = true
	return bar
}

// openMain opens the main window, or brings it to the front, and has the page
// run a command from its menu bar ("" for none, see AppMenu.tsx).
func (a *App) openMain(command string) {
	a.setDockHidden(false)
	wails := application.Get()
	if window := mainWindow(); window != nil {
		window.Show()
		window.Restore()
		window.Focus()
		if command != "" {
			wails.Event.Emit("menu:command", command)
		}
		return
	}
	var query url.Values
	if command != "" {
		query = url.Values{"run": {command}}
	}
	window := wails.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:      MainWindow,
		Title:     "mead",
		URL:       PageURL(os.Getenv("FRONTEND_DEVSERVER_URL"), query),
		Width:     1180,
		Height:    800,
		MinWidth:  820,
		MinHeight: 520,
		// A folder dropped on the Meadow panel (data-file-drop-target) sets up a project.
		EnableFileDrop: true,
		// Linux has no equivalent, so the window gets a normal title bar there.
		Mac: application.MacWindow{
			TitleBar: titleBar(),
			Backdrop: application.MacBackdropTranslucent,
		},
	})
	window.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) { a.mainClosing(window, event) })
	window.OnWindowEvent(events.Common.WindowFilesDropped, func(event *application.WindowEvent) {
		a.onFilesDropped(event.Context().DroppedFiles())
	})
	window.Focus()
}

// mainClosing quits mead when its window closes, unless it has a menu bar item to
// stay for. A window with a job still running is only hidden until it's done, so
// the page can report how it went and is as it was if the user comes back.
func (a *App) mainClosing(window application.Window, event *application.WindowEvent) {
	closeOtherWindows()
	if !a.menuBar.isOn() {
		if toolbar.Available { // Linux quits by itself
			go application.Get().Quit()
		}
		return
	}
	if a.jobs.Running() > 0 {
		event.Cancel()
		window.Hide()
	}
	// Not from here, which is on the main thread that it waits for.
	go func() {
		a.setDockHidden(true)
		if event.IsCancelled() {
			a.closeWhenIdle(window)
		}
	}()
}

// idleTime gives the page time to report a finished job before it goes.
const idleTime = 10 * time.Second

// closeWhenIdle closes a hidden window once its jobs are done, which frees the
// page's memory.
func (a *App) closeWhenIdle(window application.Window) {
	idle := 0 * time.Second
	for range time.Tick(time.Second) {
		// Not window.IsVisible, which is false while another app covers it.
		if !a.isDockHidden() || mainWindow() != window {
			return // reopened, or gone
		}
		if a.jobs.Running() > 0 {
			idle = 0
		} else if idle += time.Second; idle >= idleTime {
			window.Close()
			return
		}
	}
}
