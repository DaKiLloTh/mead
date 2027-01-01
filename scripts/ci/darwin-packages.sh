#!/bin/bash
# Prints the packages whose tests have to run on macOS: those that build
# different files there than on Linux, and those whose tests ask which system
# they are on or run a macOS program. The rest are tested on Linux only.
set -euo pipefail
cd "$(dirname "$0")/../.."

files() {
  GOOS=$1 CGO_ENABLED=1 go list -e -f '{{.ImportPath}} {{.GoFiles}} {{.CgoFiles}} {{.TestGoFiles}} {{.XTestGoFiles}}' ./...
}

module=$(go list -m)
{
  # Lines only macOS has.
  comm -23 <(files darwin | sort) <(files linux | sort) | awk '{print $1}'
  git ls-files '*_test.go' |
    xargs grep -lE 'GOOS|"(/usr/bin/)?(codesign|defaults|ditto|hdiutil|launchctl|mdls|osascript|pkgbuild|pkgutil|plutil|productbuild|spctl|sw_vers|xattr)"' |
    xargs -n1 dirname | sed "s|^|$module/|"
} | sort -u
