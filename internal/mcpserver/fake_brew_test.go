package mcpserver

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/store"
)

// fakeHomebrew answers the read-only commands for a Homebrew with three
// formulae and a cask, and fails anything else.
const fakeHomebrew = `#!/bin/sh
root='@ROOT@'
formula() {
	printf '{"name":"%s","full_name":"%s","tap":"homebrew/core","desc":"%s","homepage":"https://example.com/%s","license":"MIT","versions":{"stable":"%s"},"dependencies":[],"installed":[%s],"outdated":%s,"pinned":false}' "$1" "$1" "$1 tool" "$1" "$2" "$3" "$4"
}
wget() { formula wget 1.25.0 '{"version":"1.24.0","installed_on_request":true,"time":1700000000}' true; }
node() { formula node 24.1.0 '{"version":"24.1.0","installed_on_request":true,"time":1700000000}' false; }
jq() { formula jq 1.8.0 '{"version":"1.8.0","installed_on_request":false,"time":1700000000}' false; }
firefox='{"token":"firefox","full_token":"firefox","tap":"homebrew/cask","name":["Firefox"],"desc":"Web browser","homepage":"https://example.com/firefox","version":"140.0","installed":"140.0","outdated":false,"artifacts":[]}'
case "$*" in
"info --json=v2 --installed") echo "{\"formulae\":[$(wget),$(node),$(jq)],\"casks\":[$firefox]}" ;;
"info --json=v2 --installed --formula") echo "{\"formulae\":[$(wget),$(node),$(jq)],\"casks\":[]}" ;;
info*wget*) echo "{\"formulae\":[$(wget)],\"casks\":[]}" ;;
info*node*) echo "{\"formulae\":[$(node)],\"casks\":[]}" ;;
info*jq*) echo "{\"formulae\":[$(jq)],\"casks\":[]}" ;;
info*) echo '{"formulae":[],"casks":[]}' ;;
"outdated --json=v2"*) echo '{"formulae":[{"name":"wget","installed_versions":["1.24.0"],"current_version":"1.25.0","pinned":false}],"casks":[]}' ;;
"tap-info --json --installed") echo '[{"name":"someone/tools","trusted":false,"official":false,"installed":true}]' ;;
"trust --json=v1") echo '{"taps":[],"formulae":[],"casks":[],"commands":[]}' ;;
"search --formula"*) echo wget ;;
"search --cask"*) echo wgetter ;;
"--version") echo "Homebrew 5.0.0" ;;
"--prefix"|"--repository"|"--repo") echo "$root" ;;
"--prefix "*) echo "$root/opt/$2" ;;
"--cellar") echo "$root/Cellar" ;;
"--caskroom") echo "$root/Caskroom" ;;
"--cache") echo "$root/cache" ;;
"services info --all --json") echo '[{"name":"wget","status":"none","running":false}]' ;;
"doctor") ;;
"commands"*) printf 'info\nvulns\n' ;;
"vulns"*) echo '[]' ;;
"upgrade --dry-run"*) printf '==> Would upgrade 1 outdated package:\nwget 1.24.0 -> 1.25.0\n' ;;
"cleanup --dry-run") echo "==> This operation would free approximately 1MB of disk space." ;;
"leaves") printf 'node\nwget\n' ;;
"uses"*|"missing"|"linkage"*) ;;
"verify"*) ;;
"formulae") printf 'jq\nnode\nwget\n' ;;
"casks") echo firefox ;;
"config") echo "HOMEBREW_VERSION: 5.0.0" ;;
"bundle"*) ;;
*) echo "fake brew: $*" >&2; exit 1 ;;
esac
`

// TestRealReadsAFakeHomebrew runs every read against a fake brew, so that
// Real is tested without waiting on the machine's own Homebrew.
func TestRealReadsAFakeHomebrew(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the fake brew is a shell script")
	}
	root := t.TempDir()
	for _, f := range []string{"wget", "node", "jq"} {
		armPut(t, filepath.Join(root, "Cellar", f, "1.0", "bin", f), "x")
	}
	armPut(t, filepath.Join(root, "cache", "downloads", "wget.tar.gz"), "cached")
	armPut(t, filepath.Join(root, "cache", "api", "internal", "executables.txt"), "wget(1.25.0): wget\n")
	script := filepath.Join(root, "bin", "brew")
	armPut(t, script, strings.ReplaceAll(fakeHomebrew, "@ROOT@", root))
	if err := os.Chmod(script, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(brew.SetPathForTest(script))
	// Nothing of this machine's is looked at: its home, shell or Brewfile.
	t.Setenv("HOME", t.TempDir())
	t.Setenv("SHELL", "")

	shared := data
	shared.Settings.PreviewLookupsOff = true
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	readEverything(ctx, t, &Real{UserData: func() store.UserData { return shared }, PermissionsPath: filepath.Join(t.TempDir(), "a.json")})
}
