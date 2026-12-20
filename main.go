package main

import (
	"embed"
	"log"
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/app"
)

//go:embed all:frontend/dist
var assets embed.FS

// appIcon is the window icon on Linux, and the icon in the About box. The Dock
// and Finder read theirs from the app bundle.
//
//go:embed build/appicon.png
var appIcon []byte

// startURL is the page the window opens. The language, text size and other
// choices kept in local storage belong to the address they were saved from, and
// mead 2.4 and earlier used wails://wails, where Wails 3 uses wails://localhost.
// `wails3 dev` has a Vite server, and needs Wails' own address to reach it.
func startURL(devServer string) string {
	if devServer != "" {
		return "/"
	}
	return "wails://wails/"
}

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

	wails.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:      app.MainWindow,
		Title:     "mead",
		URL:       startURL(os.Getenv("FRONTEND_DEVSERVER_URL")),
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

	if err := wails.Run(); err != nil {
		log.Fatal(err)
	}
}
