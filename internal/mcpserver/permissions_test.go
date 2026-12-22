package mcpserver

import "testing"

func TestPrivateToolsStartOff(t *testing.T) {
	p := DefaultPermissions()
	if p.Allows("list_leftovers") || !p.Allows("disk_usage") || p.Allows("install") {
		t.Error("wrong defaults")
	}
	p.Tools["list_leftovers"] = true
	if !p.Allows("list_leftovers") {
		t.Error("couldn't turn it on")
	}
	all := DefaultPermissions().WithDefaults()
	if len(all.Tools) != len(ReadTools)+len(ChangeTools) || all.Tools["list_leftovers"] || !all.Tools["disk_usage"] || all.Tools["install"] {
		t.Errorf("WithDefaults = %v", all.Tools)
	}
	off := Permissions{Tools: map[string]bool{"install": true}}.WithDefaults()
	if !off.Tools["disk_usage"] || !off.Tools["install"] || off.Tools["list_leftovers"] || off.Enabled {
		t.Errorf("with assistants off, the switches still show what they'd allow: %v", off.Tools)
	}
}

func TestTildeHome(t *testing.T) {
	for in, want := range map[string]string{
		`"/Users/dan/Library/Caches/x"`: `"~/Library/Caches/x"`,
		`"/Users/dan"`:                  `"~"`,
		`"/Users/danny/x"`:              `"/Users/danny/x"`,
		`"/Applications/A.app"`:         `"/Applications/A.app"`,
	} {
		if got := tildeHome(in, "/Users/dan/"); got != want {
			t.Errorf("%s = %s", in, got)
		}
	}
	if tildeHome(`"/x"`, "/") != `"/x"` {
		t.Error("a home of / changed the text")
	}
}
