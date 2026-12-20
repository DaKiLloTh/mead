package brew

import "testing"

func hasCask(c Collection) bool {
	for _, p := range c.Packages {
		if p.IsCask {
			return true
		}
	}
	return false
}

func TestGetCollections_LeavesOutCasksWithoutAppBundles(t *testing.T) {
	with, without := GetCollections(true), GetCollections(false)
	if len(with) != len(without) {
		t.Fatalf("got %d collections, want %d", len(without), len(with))
	}
	found := false
	for i := range with {
		found = found || hasCask(with[i])
		if hasCask(without[i]) {
			t.Errorf("%s still has a cask", without[i].Name)
		}
		if len(without[i].Packages) == 0 {
			t.Errorf("%s has nothing left to install", without[i].Name)
		}
	}
	if !found {
		t.Error("the full list lost its casks")
	}
}

func TestFindCollection(t *testing.T) {
	if c := FindCollection("Databases", true); c == nil || !hasCask(*c) {
		t.Errorf("Databases with app bundles = %+v, want its cask", c)
	}
	if c := FindCollection("Databases", false); c == nil || hasCask(*c) {
		t.Errorf("Databases without app bundles = %+v, want no casks", c)
	}
	if c := FindCollection("nope", true); c != nil {
		t.Errorf("unknown collection = %+v, want nil", c)
	}
}

// terraform left homebrew/core, so the DevOps bundle couldn't install.
func TestDevOpsCollectionUsesOpenTofu(t *testing.T) {
	c := FindCollection("DevOps", true)
	if c == nil {
		t.Fatal("no DevOps collection")
	}
	found := false
	for _, p := range c.Packages {
		if p.Name == "terraform" {
			t.Error("terraform isn't in homebrew/core")
		}
		found = found || p.Name == "opentofu"
	}
	if !found {
		t.Error("opentofu is missing")
	}
}
