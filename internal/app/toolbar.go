package app

import (
	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/toolbar"
)

// MainWindow is the name of mead's window.
const MainWindow = "main"

// SetToolbar shows the page's title and buttons in the window's toolbar. The
// page only calls it when Capabilities.HasNativeToolbar is true.
func (a *App) SetToolbar(state toolbar.State) {
	wails := application.Get()
	window, ok := wails.Window.GetByName(MainWindow)
	if !ok {
		return
	}
	application.InvokeSync(func() {
		native := window.NativeWindow()
		if native == nil {
			return // the window has closed
		}
		toolbar.Apply(native, state, func(b toolbar.Button) { wails.Event.Emit(b.Event()) })
	})
}
