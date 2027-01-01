//go:build darwin

package runningapps

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework AppKit
#import <AppKit/AppKit.h>
#include <stdlib.h>

// quitApp asks the app at path to quit, as choosing Quit from its menu does.
// It returns how many running apps it asked. An app with unsaved work shows
// its own dialog. It never forces anything.
static int quitApp(const char *path, const char *bundleID) {
	@autoreleasepool {
		NSString *want = [[NSString stringWithUTF8String:path] lowercaseString];
		int asked = 0;
		for (NSRunningApplication *app in NSWorkspace.sharedWorkspace.runningApplications) {
			if (app.bundleURL == nil) continue;
			if ([[app.bundleURL.path lowercaseString] isEqualToString:want]) {
				[app terminate];
				asked++;
			}
		}
		return asked;
	}
}
*/
import "C"

import (
	"context"
	"fmt"
	"unsafe"
)

type systemQuitter struct{}

func (systemQuitter) Quit(_ context.Context, app App) error {
	path := C.CString(app.Path)
	defer C.free(unsafe.Pointer(path))
	id := C.CString(app.BundleID)
	defer C.free(unsafe.Pointer(id))
	if C.quitApp(path, id) == 0 {
		return fmt.Errorf("%s isn't open", app.Name)
	}
	return nil
}
