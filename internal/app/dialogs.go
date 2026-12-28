package app

import "github.com/wailsapp/wails/v3/pkg/application"

// askSavePath shows the system's save dialog and returns the chosen path, or ""
// if the user cancelled.
var askSavePath = func(title, filename string) (string, error) {
	return application.Get().Dialog.SaveFileWithOptions(&application.SaveFileDialogOptions{
		Title:                title,
		Filename:             filename,
		CanCreateDirectories: true,
	}).PromptForSingleSelection()
}

// askOpenPath shows the system's file picker and returns the chosen path, or ""
// if the user cancelled.
var askOpenPath = func(title string) (string, error) {
	return application.Get().Dialog.OpenFileWithOptions(&application.OpenFileDialogOptions{
		Title:          title,
		CanChooseFiles: true,
	}).PromptForSingleSelection()
}

// askOpenFolder shows the system's folder picker and returns the chosen folder,
// or "" if the user cancelled.
var askOpenFolder = func(title string) (string, error) {
	return application.Get().Dialog.OpenFileWithOptions(&application.OpenFileDialogOptions{
		Title:                title,
		CanChooseDirectories: true,
		CanChooseFiles:       false,
		CanCreateDirectories: false,
	}).PromptForSingleSelection()
}
