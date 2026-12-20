package main

import (
	"embed"
	"log"
	"os"
	"slices"

	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/app"
	"mead/internal/menubar"
)

//go:embed all:frontend/dist
var assets embed.FS

// appIcon is the window icon on Linux, and the icon in the About box. The Dock
// and Finder read theirs from the app bundle.
//
//go:embed build/appicon.png
var appIcon []byte

func main() {
	// How mead starts at login (see internal/menubar).
	background := slices.Contains(os.Args[1:], menubar.BackgroundFlag)
	mac := application.MacOptions{}
	if background {
		mac.ActivationPolicy = application.ActivationPolicyAccessory // not in the Dock
	}

	// The app opens its own windows once it starts (see internal/app/windows.go).
	wails := application.New(application.Options{
		Name:        "mead",
		Description: "A native Homebrew GUI.",
		Icon:        appIcon,
		Services:    []application.Service{application.NewService(app.New(background))},
		Assets:      application.AssetOptions{Handler: application.AssetFileServerFS(assets)},
		Mac:         mac,
		Linux:       application.LinuxOptions{ProgramName: "mead"},
	})
	if err := wails.Run(); err != nil {
		log.Fatal(err)
	}
}
