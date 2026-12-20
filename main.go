package main

import (
	"embed"
	"log"
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"mead/internal/app"
)

//go:embed all:frontend/dist
var assets embed.FS

// appIcon is the window icon on Linux, and the icon in the About box. The Dock
// and Finder read theirs from the app bundle.
//
//go:embed build/appicon.png
var appIcon []byte

// titleBar lets the sidebar run up behind the window buttons. mead puts its own
// items in the toolbar (see internal/toolbar), and they stay in full screen.
func titleBar() application.MacTitleBar {
	bar := application.MacTitleBarHiddenInset
	bar.ShowToolbarWhenFullscreen = true
	return bar
}

func main() {
	wails := application.New(application.Options{
		Name:        "mead",
		Description: "A native Homebrew GUI.",
		Icon:        appIcon,
		Services:    []application.Service{application.NewService(app.New())},
		Assets:      application.AssetOptions{Handler: application.AssetFileServerFS(assets)},
		Mac:         application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
		Linux:       application.LinuxOptions{ProgramName: "mead"},
	})

	window := wails.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:      app.MainWindow,
		Title:     "mead",
		URL:       app.PageURL(os.Getenv("FRONTEND_DEVSERVER_URL"), nil),
		Width:     1180,
		Height:    800,
		MinWidth:  820,
		MinHeight: 520,
		// Linux has no equivalent, so the window gets a normal title bar there.
		Mac: application.MacWindow{
			TitleBar: titleBar(),
			Backdrop: application.MacBackdropTranslucent,
		},
	})

	window.OnWindowEvent(events.Common.WindowClosing, func(*application.WindowEvent) { app.CloseOtherWindows() })

	if err := wails.Run(); err != nil {
		log.Fatal(err)
	}
}
