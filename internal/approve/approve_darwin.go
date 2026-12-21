//go:build darwin

package approve

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework Foundation -framework LocalAuthentication
#import <Foundation/Foundation.h>
#import <LocalAuthentication/LocalAuthentication.h>
#include <stdlib.h>

// approve shows the system's Touch ID or password prompt. It returns 1 if the
// person approved, 0 if they didn't (or it timed out), and -1 with *err set
// if the prompt can't be shown.
static int approve(const char *reason, double seconds, char **err) {
	@autoreleasepool {
		LAContext *context = [[LAContext alloc] init];
		NSError *error = nil;
		if (![context canEvaluatePolicy:LAPolicyDeviceOwnerAuthentication error:&error]) {
			*err = strdup(error.localizedDescription.UTF8String ?: "unavailable");
			return -1;
		}
		dispatch_semaphore_t done = dispatch_semaphore_create(0);
		__block int approved = 0;
		[context evaluatePolicy:LAPolicyDeviceOwnerAuthentication
		        localizedReason:[NSString stringWithUTF8String:reason]
		                  reply:^(BOOL ok, NSError *e) {
			approved = ok ? 1 : 0;
			dispatch_semaphore_signal(done);
		}];
		if (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(seconds * NSEC_PER_SEC))) != 0) {
			[context invalidate]; // closes the prompt; the reply then says no
			dispatch_semaphore_wait(done, DISPATCH_TIME_FOREVER);
			return 0;
		}
		return approved;
	}
}
*/
import "C"

import (
	"errors"
	"unsafe"
)

func ask(reason string) (bool, error) {
	cReason := C.CString(reason)
	defer C.free(unsafe.Pointer(cReason))
	var cErr *C.char
	switch C.approve(cReason, C.double(Timeout.Seconds()), &cErr) {
	case 1:
		return true, nil
	case 0:
		return false, nil
	default:
		defer C.free(unsafe.Pointer(cErr))
		return false, errors.Join(ErrUnavailable, errors.New(C.GoString(cErr)))
	}
}
