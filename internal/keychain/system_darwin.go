//go:build darwin && !server

package keychain

/*
#cgo LDFLAGS: -framework Security -framework CoreFoundation
#include <Security/Security.h>
#include <CoreFoundation/CoreFoundation.h>
#include <stdlib.h>
#include <string.h>

static CFMutableDictionaryRef baseQuery(const char *service, const char *account) {
	CFMutableDictionaryRef q = CFDictionaryCreateMutable(NULL, 0, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
	CFStringRef s = CFStringCreateWithCString(NULL, service, kCFStringEncodingUTF8);
	CFStringRef a = CFStringCreateWithCString(NULL, account, kCFStringEncodingUTF8);
	CFDictionarySetValue(q, kSecClass, kSecClassGenericPassword);
	CFDictionarySetValue(q, kSecAttrService, s);
	CFDictionarySetValue(q, kSecAttrAccount, a);
	CFRelease(s);
	CFRelease(a);
	return q;
}

// meadKeychainGet returns 0 and a malloc'd copy of the secret in *out, or the OSStatus.
static int meadKeychainGet(const char *service, const char *account, char **out, int *outLen) {
	CFMutableDictionaryRef q = baseQuery(service, account);
	CFDictionarySetValue(q, kSecReturnData, kCFBooleanTrue);
	CFDictionarySetValue(q, kSecMatchLimit, kSecMatchLimitOne);
	CFTypeRef result = NULL;
	OSStatus st = SecItemCopyMatching(q, &result);
	CFRelease(q);
	if (st != errSecSuccess) return (int)st;
	CFDataRef data = (CFDataRef)result;
	CFIndex n = CFDataGetLength(data);
	*out = malloc(n + 1);
	memcpy(*out, CFDataGetBytePtr(data), n);
	(*out)[n] = 0;
	*outLen = (int)n;
	CFRelease(result);
	return 0;
}

static int meadKeychainSet(const char *service, const char *account, const char *secret, int n) {
	CFMutableDictionaryRef q = baseQuery(service, account);
	CFDataRef data = CFDataCreate(NULL, (const UInt8 *)secret, n);
	CFMutableDictionaryRef update = CFDictionaryCreateMutable(NULL, 0, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
	CFDictionarySetValue(update, kSecValueData, data);
	OSStatus st = SecItemUpdate(q, update);
	if (st == errSecItemNotFound) {
		CFDictionarySetValue(q, kSecValueData, data);
		st = SecItemAdd(q, NULL);
	}
	CFRelease(update);
	CFRelease(data);
	CFRelease(q);
	return (int)st;
}

static int meadKeychainDelete(const char *service, const char *account) {
	CFMutableDictionaryRef q = baseQuery(service, account);
	OSStatus st = SecItemDelete(q);
	CFRelease(q);
	return (int)st;
}
*/
import "C"

import (
	"fmt"
	"unsafe"
)

// system is the macOS Keychain, through the Security framework. The secret
// passes in memory and never on a command line.
type system struct{}

const errSecItemNotFound = -25300

func statusError(what string, st C.int) error {
	return fmt.Errorf("the Keychain wouldn't %s (error %d)", what, int(st))
}

func (system) Get() (string, error) {
	svc, acct := C.CString(Service), C.CString(Account)
	defer C.free(unsafe.Pointer(svc))
	defer C.free(unsafe.Pointer(acct))
	var out *C.char
	var n C.int
	st := C.meadKeychainGet(svc, acct, &out, &n)
	if int(st) == errSecItemNotFound {
		return "", ErrNotFound
	}
	if st != 0 {
		return "", statusError("be read", st)
	}
	defer C.free(unsafe.Pointer(out))
	return C.GoStringN(out, n), nil
}

func (system) Set(secret string) error {
	svc, acct := C.CString(Service), C.CString(Account)
	defer C.free(unsafe.Pointer(svc))
	defer C.free(unsafe.Pointer(acct))
	b := C.CString(secret)
	defer C.free(unsafe.Pointer(b))
	if st := C.meadKeychainSet(svc, acct, b, C.int(len(secret))); st != 0 {
		return statusError("save it", st)
	}
	return nil
}

func (system) Delete() error {
	svc, acct := C.CString(Service), C.CString(Account)
	defer C.free(unsafe.Pointer(svc))
	defer C.free(unsafe.Pointer(acct))
	if st := C.meadKeychainDelete(svc, acct); st != 0 && int(st) != errSecItemNotFound {
		return statusError("remove it", st)
	}
	return nil
}
