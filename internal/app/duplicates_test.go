package app

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/store"
)

func dupApp(groups []brew.DuplicateGroup, err error) (*App, *[]string) {
	var dirs []string
	a := &App{store: store.NewInMemory()}
	a.duplicates = func(_ context.Context, appDirs []string) ([]brew.DuplicateGroup, error) {
		dirs = appDirs
		return groups, err
	}
	return a, &dirs
}

func TestFindDuplicatesLooksInTheAppFolders(t *testing.T) {
	a, dirs := dupApp([]brew.DuplicateGroup{{ID: "x"}}, nil)
	_ = a.store.SetCaskAppDir("/Users/x/Apps")
	got, err := a.FindDuplicates()
	if err != nil || len(got) != 1 {
		t.Fatalf("got %v, err %v", got, err)
	}
	if len(*dirs) < 3 || (*dirs)[0] != "/Applications" || !strings.HasSuffix((*dirs)[1], filepath.Join("", "Applications")) || (*dirs)[len(*dirs)-1] != "/Users/x/Apps" {
		t.Errorf("dirs = %v", *dirs)
	}
}

func TestFindDuplicatesPassesTheErrorOn(t *testing.T) {
	a, _ := dupApp(nil, errors.New("no brew"))
	if _, err := a.FindDuplicates(); err == nil {
		t.Error("want the error")
	}
}

func TestTrashDuplicateAppOnlyMovesACopyTheScanFound(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a, _ := dupApp([]brew.DuplicateGroup{{
		Kind: brew.DupManualCopy,
		Items: []brew.DuplicateItem{
			{Kind: "cask", Name: "firefox", Path: "/Applications/Firefox.app"},
			{Kind: "app", Name: "Firefox.app", Path: "/Users/x/Applications/Firefox.app"},
		},
	}}, nil)
	if err := a.TrashDuplicateApp("/Users/x/Applications/Firefox.app"); err != nil {
		t.Errorf("a found copy: %v", err)
	}
	// The cask's own app is listed, but it isn't a copy to trash.
	for _, path := range []string{"/Applications/Firefox.app", "/Users/x/Documents", "/", ""} {
		if err := a.TrashDuplicateApp(path); err == nil {
			t.Errorf("%q was accepted", path)
		}
	}
}

func TestTrashDuplicateAppFailsWhenTheScanDoes(t *testing.T) {
	a, _ := dupApp(nil, errors.New("no brew"))
	if err := a.TrashDuplicateApp("/Users/x/Applications/Firefox.app"); err == nil {
		t.Error("want the error")
	}
}
