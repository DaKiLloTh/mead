package app

import (
	"net/url"
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"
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

// CloseOtherWindows closes everything but the main window. Closing that one
// quits mead, which it can't do while another is open.
func CloseOtherWindows() {
	for _, window := range application.Get().Window.GetAll() {
		if window.Name() != MainWindow {
			window.Close()
		}
	}
}
