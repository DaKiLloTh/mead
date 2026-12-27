package security

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// What `brew generate-zap` prints, as in Homebrew's dev-cmd/generate-zap.rb.
const zapStanza = `zap trash: [
       "~/Library/Application Support/Demo",
       "~/Library/Caches/com.example.demo*",
     ],
     delete: "/Library/LaunchDaemons/com.example.demo.helper.plist",
     rmdir: "~/Library/Application Support/Example"
`

func TestParseZap(t *testing.T) {
	trash, del := parseZap(zapStanza)
	if want := []string{"~/Library/Application Support/Demo", "~/Library/Caches/com.example.demo*"}; !reflect.DeepEqual(trash, want) {
		t.Errorf("trash = %v, want %v", trash, want)
	}
	if want := []string{"/Library/LaunchDaemons/com.example.demo.helper.plist"}; !reflect.DeepEqual(del, want) {
		t.Errorf("delete = %v, want %v", del, want)
	}
	if trash, del := parseZap("zap :not_required\n"); trash != nil || del != nil {
		t.Errorf("not_required gave %v %v", trash, del)
	}
}

// fakeHome makes a home folder with an app's files in it.
func fakeHome(t *testing.T) string {
	home := t.TempDir()
	t.Setenv("HOME", home)
	for _, f := range []string{
		"Library/Application Support/Demo/data.db",
		"Library/Caches/com.example.demo/a",
		"Library/Caches/com.example.demo.helper/b",
		"Library/Caches/other/c",
	} {
		path := filepath.Join(home, f)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("12345"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return home
}

func fakeZap(t *testing.T, out string, err error) {
	real := runGenerateZap
	t.Cleanup(func() { runGenerateZap = real })
	runGenerateZap = func(context.Context, string) (string, error) { return out, err }
}

func TestFindAppFiles(t *testing.T) {
	home := fakeHome(t)
	fakeZap(t, zapStanza, nil)
	files, err := FindAppFiles(context.Background(), "demo")
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, f := range files {
		got = append(got, strings.TrimPrefix(f.Path, home))
		if f.NeedsAdmin || f.SizeBytes != 5 {
			t.Errorf("%s: admin %v, size %d", f.Path, f.NeedsAdmin, f.SizeBytes)
		}
	}
	// The wildcard matched two folders, and the missing daemon isn't listed.
	want := []string{"/Library/Application Support/Demo", "/Library/Caches/com.example.demo", "/Library/Caches/com.example.demo.helper"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}
}

func TestFindAppFilesMarksSystemFilesForAnAdmin(t *testing.T) {
	fakeHome(t)
	system := t.TempDir() // stands in for /Library
	fakeZap(t, `zap delete: "`+system+`"`, nil)
	files, err := FindAppFiles(context.Background(), "demo")
	if err != nil || len(files) != 1 || !files[0].NeedsAdmin {
		t.Errorf("files = %+v, %v", files, err)
	}
}

func TestFindAppFilesErrors(t *testing.T) {
	fakeHome(t)
	fakeZap(t, "", errors.New("Unable to generate a complete zap stanza"))
	if _, err := FindAppFiles(context.Background(), "demo"); err == nil || !strings.Contains(err.Error(), "zap stanza") {
		t.Errorf("err = %v, want brew's", err)
	}
	if _, err := FindAppFiles(context.Background(), "--force"); err == nil {
		t.Error("want a bad name refused")
	}
}

func TestTrashAppFilesOnlyMovesTheAppsOwnFiles(t *testing.T) {
	home := fakeHome(t)
	fakeZap(t, zapStanza, nil)
	var trashed []string
	real := moveToTrash
	t.Cleanup(func() { moveToTrash = real })
	moveToTrash = func(path string) error { trashed = append(trashed, path); return nil }

	demo := filepath.Join(home, "Library/Application Support/Demo")
	other := filepath.Join(home, "Library/Caches/other")
	err := TrashAppFiles(context.Background(), "demo", []string{demo, other, home})
	if !reflect.DeepEqual(trashed, []string{demo}) {
		t.Errorf("trashed %v, want only %v", trashed, demo)
	}
	if err == nil || !strings.Contains(err.Error(), other) || !strings.Contains(err.Error(), home+":") {
		t.Errorf("err = %v, want the refused paths named", err)
	}
}

func TestTrashAppFilesReportsFailures(t *testing.T) {
	home := fakeHome(t)
	fakeZap(t, zapStanza, nil)
	real := moveToTrash
	t.Cleanup(func() { moveToTrash = real })
	moveToTrash = func(string) error { return errors.New("locked") }
	if err := TrashAppFiles(context.Background(), "demo", []string{filepath.Join(home, "Library/Application Support/Demo")}); err == nil || !strings.Contains(err.Error(), "locked") {
		t.Errorf("err = %v", err)
	}
	fakeZap(t, "", errors.New("no brew"))
	if err := TrashAppFiles(context.Background(), "demo", nil); err == nil {
		t.Error("want brew's error")
	}
}

func TestTrashItemPutsAFileInTheTrash(t *testing.T) {
	// It puts a file in the real Trash, so it only runs when asked.
	if os.Getenv("MEAD_TEST_TRASH") == "" {
		t.Skip("set MEAD_TEST_TRASH=1 to try the real Trash")
	}
	dir := t.TempDir()
	path := filepath.Join(dir, "mead-trash-test.txt")
	if err := os.WriteFile(path, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := trashItem(path); err != nil {
		t.Skipf("no Trash here: %v", err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Errorf("%s is still there", path)
	}
	if err := trashItem(filepath.Join(dir, "missing")); err == nil {
		t.Error("want an error for a missing file")
	}
}

func TestDryRunTrashAppFilesMovesNothing(t *testing.T) {
	home := fakeHome(t)
	fakeZap(t, zapStanza, nil)
	t.Setenv("MEAD_DRY_RUN", "1")
	var trashed []string
	real := moveToTrash
	t.Cleanup(func() { moveToTrash = real })
	moveToTrash = func(path string) error { trashed = append(trashed, path); return nil }
	demo := filepath.Join(home, "Library/Application Support/Demo")
	if err := TrashAppFiles(context.Background(), "demo", []string{demo}); err != nil {
		t.Fatal(err)
	}
	if len(trashed) != 0 {
		t.Errorf("trashed %v in a dry run", trashed)
	}
}
