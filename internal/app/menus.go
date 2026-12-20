package app

import (
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/menus"
)

// appMenus holds the menus between updates, so macOS keeps using the same ones.
type appMenus struct {
	mu      sync.Mutex
	bar     *application.Menu
	context *application.ContextMenu
}

// SetMenuBar shows the items in the Mac menu bar. Choosing one sends the page a
// "menu:command" event with its ID. The page only calls it when
// Capabilities.HasNativeMenus is true.
func (a *App) SetMenuBar(items []menus.Item) {
	a.menus.mu.Lock()
	defer a.menus.mu.Unlock()
	wails := application.Get()
	if a.menus.bar == nil {
		a.menus.bar = application.NewMenu()
	}
	menus.Fill(a.menus.bar, items, func(id string) {
		if id == menuQuit {
			quitFromMenuBar()
			return
		}
		wails.Event.Emit("menu:command", id)
	})
	application.InvokeSync(func() { wails.Menu.SetApplicationMenu(a.menus.bar) })
}

// quitFromMenuBar does what closing the main window does (see mainClosing), so
// Command-Q leaves the menu bar item running too. That item has its own Quit.
func quitFromMenuBar() {
	if window := mainWindow(); window != nil {
		window.Close()
		return
	}
	application.Get().Quit()
}

// ShowContextMenu opens a menu at a point on the page. Choosing an item sends
// the page a "menu:context" event with its ID.
func (a *App) ShowContextMenu(items []menus.Item, x, y int) {
	wails := application.Get()
	window, ok := wails.Window.GetByName(MainWindow)
	if !ok {
		return
	}
	const name = "page"
	a.menus.mu.Lock()
	if a.menus.context == nil {
		a.menus.context = application.NewContextMenu(name)
	}
	menus.Fill(a.menus.context.Menu, items, func(id string) { wails.Event.Emit("menu:context", id) })
	a.menus.mu.Unlock()
	window.OpenContextMenu(&application.ContextMenuData{Id: name, X: x, Y: y})
}
