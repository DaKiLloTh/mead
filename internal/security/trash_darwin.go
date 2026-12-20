//go:build darwin

package security

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework Foundation
#import <Foundation/Foundation.h>
#include <stdlib.h>

// trash moves a file to the Trash, as Finder does, so it can be put back.
static char *trash(const char *path) {
	@autoreleasepool {
		NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
		NSError *error = nil;
		if ([NSFileManager.defaultManager trashItemAtURL:url resultingItemURL:nil error:&error]) return NULL;
		return strdup(error.localizedDescription.UTF8String ?: "unknown error");
	}
}
*/
import "C"

import (
	"errors"
	"unsafe"
)

func trashItem(path string) error {
	cPath := C.CString(path)
	defer C.free(unsafe.Pointer(cPath))
	if msg := C.trash(cPath); msg != nil {
		defer C.free(unsafe.Pointer(msg))
		return errors.New(C.GoString(msg))
	}
	return nil
}
