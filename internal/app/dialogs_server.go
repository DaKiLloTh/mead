//go:build server

package app

import (
	"errors"
	"os"
)

// The server build has no native dialogs. For tests in a browser, the paths
// they would pick come from MEAD_TEST_SAVE_PATH, MEAD_TEST_OPEN_PATH and MEAD_TEST_FOLDER_PATH.
// The shipped app doesn't read them.
func init() {
	askSavePath = func(string, string) (string, error) {
		return testPath("MEAD_TEST_SAVE_PATH")
	}
	askOpenPath = func(string) (string, error) {
		return testPath("MEAD_TEST_OPEN_PATH")
	}
	askOpenFolder = func(string) (string, error) {
		return testPath("MEAD_TEST_FOLDER_PATH")
	}
}

func testPath(env string) (string, error) {
	p := os.Getenv(env)
	if p == "" {
		return "", errors.New("no file dialog in the server build: set " + env)
	}
	return p, nil
}
