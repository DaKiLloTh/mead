package mcpserver

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/runningapps"
	"mead/internal/store"
)

func TestPlanNamesTheOpenAppsOfCasksItWouldUpgrade(t *testing.T) {
	var asked []string
	r := &Real{
		UserData: func() store.UserData { return store.UserData{} },
		OpenApps: func(_ context.Context, casks []string) ([]runningapps.App, error) {
			asked = casks
			return []runningapps.App{{Cask: "firefox", Name: "Firefox", Path: "/Applications/Firefox.app"}}, nil
		},
	}
	outdated := []brew.OutdatedPackage{
		{Name: "firefox", IsCask: true},
		{Name: "zoom", IsCask: true},
		{Name: "pinned-cask", IsCask: true, Pinned: true},
		{Name: "jq"},
	}
	snoozed := func(name string, cask bool) bool { return name == "zoom" && cask }
	got := r.runningInPlan(context.Background(), outdated, snoozed)
	if len(got) != 1 || got[0] != (RunningApp{Name: "Firefox", Cask: "firefox"}) {
		t.Errorf("got %+v", got)
	}
	if strings.Join(asked, ",") != "firefox" {
		t.Errorf("asked about %v: a snoozed, pinned or formula entry is not upgraded", asked)
	}
	// Nothing to ask about when there are no casks.
	asked = nil
	if got := r.runningInPlan(context.Background(), []brew.OutdatedPackage{{Name: "jq"}}, snoozed); got != nil || asked != nil {
		t.Errorf("got %v, asked %v", got, asked)
	}
}

func TestPlanLeavesRunningAppsOutWhenTheyCantBeFoundOut(t *testing.T) {
	r := &Real{OpenApps: func(context.Context, []string) ([]runningapps.App, error) { return nil, errors.New("no ps") }}
	if got := r.runningInPlan(context.Background(), []brew.OutdatedPackage{{Name: "firefox", IsCask: true}}, func(string, bool) bool { return false }); len(got) != 0 {
		t.Errorf("got %v", got)
	}
}

func TestPlanJSONHasRunningAppsOnlyWhenThereAreSome(t *testing.T) {
	with, _ := json.Marshal(Plan{Upgrades: []PlanItem{}, RunningApps: []RunningApp{{Name: "Firefox", Cask: "firefox"}}})
	if !strings.Contains(string(with), `"runningApps":[{"name":"Firefox","cask":"firefox"}]`) {
		t.Errorf("json = %s", with)
	}
	without, _ := json.Marshal(Plan{Upgrades: []PlanItem{}})
	if strings.Contains(string(without), "runningApps") {
		t.Errorf("json = %s", without)
	}
}

func TestRealDuplicatesUsesItsScan(t *testing.T) {
	r := &Real{
		UserData: func() store.UserData { return store.UserData{} },
		FindDuplicates: func(context.Context) ([]brew.DuplicateGroup, error) {
			return []brew.DuplicateGroup{{ID: "versioned-linked:node", Name: "node", Judged: true}}, nil
		},
	}
	got, err := r.Duplicates(context.Background())
	if err != nil || len(got.Groups) != 1 || got.Groups[0].Name != "node" {
		t.Fatalf("got %+v, err %v", got, err)
	}
	r.FindDuplicates = func(context.Context) ([]brew.DuplicateGroup, error) { return nil, errors.New("no brew") }
	if _, err := r.Duplicates(context.Background()); err == nil {
		t.Error("want the error")
	}
}

func TestFindDuplicatesToolIsAReadToolAnyAssistantMayUse(t *testing.T) {
	c := connect(t, newFake())
	got, isErr := call(t, c, FindDuplicates, nil)
	if isErr || !strings.Contains(got, "formula-and-cask:docker") {
		t.Errorf("find_duplicates = %s, %v", got, isErr)
	}
	if !slices.Contains(ReadTools, FindDuplicates) || slices.Contains(PrivateTools, FindDuplicates) || slices.Contains(ChangeTools, FindDuplicates) {
		t.Error("find_duplicates should be a read tool that is on by default")
	}
}
