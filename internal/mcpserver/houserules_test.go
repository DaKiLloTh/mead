package mcpserver

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

func TestHouseRulesToolReadsTheRules(t *testing.T) {
	f := &fake{perms: DefaultPermissions(), rules: []string{"Never upgrade postgresql", "Prefer casks"}}
	c := connect(t, f)
	text, isErr := call(t, c, HouseRules, nil)
	if isErr {
		t.Fatal(text)
	}
	var got HouseRulesAnswer
	if err := json.Unmarshal([]byte(text), &got); err != nil {
		t.Fatal(err)
	}
	if !got.Enabled || len(got.Rules) != 2 || got.Rules[0] != "Never upgrade postgresql" {
		t.Errorf("got %+v", got)
	}
	if !strings.Contains(got.Note, "approve every change") || !strings.Contains(got.Note, "no permission") {
		t.Errorf("the answer doesn't say rules can't approve anything: %q", got.Note)
	}
}

func TestHouseRulesToolWhenOffOrEmpty(t *testing.T) {
	off := connect(t, &fake{perms: DefaultPermissions(), rules: []string{"x"}, rulesOff: true})
	text, _ := call(t, off, HouseRules, nil)
	var got HouseRulesAnswer
	if err := json.Unmarshal([]byte(text), &got); err != nil || got.Enabled || len(got.Rules) != 0 || strings.Contains(text, `"x"`) {
		t.Errorf("rules turned off: %s", text)
	}
	none := connect(t, &fake{perms: DefaultPermissions()})
	text, _ = call(t, none, HouseRules, nil)
	if !strings.Contains(text, `"rules": []`) {
		t.Errorf("no rules should be an empty list, not null: %s", text)
	}
}

func TestHouseRulesToolIsOneOfTheReadSwitches(t *testing.T) {
	if !DefaultPermissions().Allows(HouseRules) {
		t.Error("house_rules is a read tool and should be on by default")
	}
	if DefaultPermissions().WithDefaults().Tools[HouseRules] != true {
		t.Error("Settings should list its switch, on")
	}
	p := DefaultPermissions()
	p.Tools = map[string]bool{HouseRules: false}
	c := connect(t, &fake{perms: p, rules: []string{"x"}})
	tools, err := c.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, tool := range tools.Tools {
		if tool.Name == HouseRules {
			t.Error("a tool turned off is still offered")
		}
	}
	p.Enabled = false
	if DefaultPermissions().Allows("install") {
		t.Error("changes are off by default")
	}
}

func TestHouseRulesToolOnlyReads(t *testing.T) {
	c := connect(t, &fake{perms: DefaultPermissions()})
	tools, err := c.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, tool := range tools.Tools {
		if tool.Name == HouseRules && (tool.Annotations == nil || !tool.Annotations.ReadOnlyHint) {
			t.Error("house_rules should be marked read only")
		}
	}
}

func TestRealReadsHouseRulesAfresh(t *testing.T) {
	rules, on := []string{"one"}, true
	r := &Real{Rules: func() ([]string, bool) { return rules, on }}
	a, err := r.HouseRules(context.Background())
	if err != nil || len(a.Rules) != 1 || !a.Enabled {
		t.Fatalf("%+v, %v", a, err)
	}
	rules, on = []string{"one", "two", "bad\x00"}, true
	if a, _ = r.HouseRules(context.Background()); len(a.Rules) != 3 || a.Rules[2] != "bad" {
		t.Errorf("a change in Settings wasn't seen, or a rule wasn't cleaned: %+v", a)
	}
	on = false
	if a, _ = r.HouseRules(context.Background()); a.Enabled || len(a.Rules) != 0 {
		t.Errorf("off still shows rules: %+v", a)
	}
}

func TestRealReadsTheStoreWhenNothingIsInjected(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	a, err := (&Real{}).HouseRules(context.Background())
	if err != nil || !a.Enabled || len(a.Rules) != 0 {
		t.Errorf("%+v, %v", a, err)
	}
}
