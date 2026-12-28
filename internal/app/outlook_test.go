package app

import (
	"context"
	"errors"
	"testing"

	"mead/internal/brew"
	"mead/internal/platform"
)

func TestMacOutlookForEachMac(t *testing.T) {
	for _, tc := range []struct {
		name     string
		mac      platform.Mac
		status   string
		relevant bool
	}{
		{"Intel Sonoma", platform.Mac{Arch: "x86_64", Major: 14, Version: "14.7"}, brew.OutlookIntel, true},
		{"Intel Tahoe", platform.Mac{Arch: "x86_64", Major: 26, Version: "26.1"}, brew.OutlookIntel, true},
		{"Apple Silicon Ventura", platform.Mac{Arch: "arm64", Major: 13, Version: "13.6"}, brew.OutlookTier3, true},
		{"Apple Silicon Sequoia", platform.Mac{Arch: "arm64", Major: 15, Version: "15.2"}, brew.OutlookApproaching, true},
		{"Apple Silicon Tahoe", platform.Mac{Arch: "arm64", Major: 26, Version: "26.1"}, brew.OutlookOK, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a := &App{
				ctx: context.Background(),
				mac: func() platform.Mac { return tc.mac },
				loadOutlook: func(_ context.Context, m platform.Mac) (*brew.Outlook, error) {
					return brew.ComputeOutlook(m, []brew.FormulaBottles{{Name: "terraform", PouredFromBottle: false}}), nil
				},
			}
			o, err := a.MacOutlook()
			if err != nil {
				t.Fatal(err)
			}
			if o.Status != tc.status || o.Relevant != tc.relevant || o.MacOS != tc.mac.Version {
				t.Errorf("got %s relevant=%v macos=%q", o.Status, o.Relevant, o.MacOS)
			}
			if tc.relevant && len(o.NoBottle) != 1 {
				t.Errorf("noBottle = %v", o.NoBottle)
			}
			if !tc.relevant && len(o.NoBottle) != 0 {
				t.Errorf("Mac that needs no warning got a list: %v", o.NoBottle)
			}
		})
	}
}

func TestMacOutlookReportsErrors(t *testing.T) {
	a := &App{
		ctx: context.Background(),
		mac: func() platform.Mac { return platform.Mac{Arch: "x86_64", Major: 14} },
		loadOutlook: func(context.Context, platform.Mac) (*brew.Outlook, error) {
			return nil, errors.New("brew is busy")
		},
	}
	if _, err := a.MacOutlook(); err == nil {
		t.Error("error swallowed")
	}
}

func TestMacOutlookDefaultsToThisMac(t *testing.T) {
	var got platform.Mac
	a := &App{ctx: context.Background(), loadOutlook: func(_ context.Context, m platform.Mac) (*brew.Outlook, error) {
		got = m
		return &brew.Outlook{}, nil
	}}
	if _, err := a.MacOutlook(); err != nil {
		t.Fatal(err)
	}
	if got != platform.CurrentMac() {
		t.Errorf("asked about %+v, not this Mac %+v", got, platform.CurrentMac())
	}
}
