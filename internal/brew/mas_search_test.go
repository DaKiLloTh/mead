package brew

import (
	"context"
	"testing"
)

const masSearchSample = ` 640199958  Apple Developer                                    (11.1.2)    Free
1496833156  Swift Playground                                   (4.7)       Free
 497799835  Xcode (Beta) Pro                                   (27.0)      £2.99
not a result line
`

func TestParseMasSearch(t *testing.T) {
	got := ParseMasSearch(masSearchSample)
	if len(got) != 3 {
		t.Fatalf("got %d results, want 3: %+v", len(got), got)
	}
	if got[0] != (MasSearchResult{ID: "640199958", Name: "Apple Developer", Version: "11.1.2", Price: "Free", Free: true}) {
		t.Errorf("first row = %+v", got[0])
	}
	if got[2].Name != "Xcode (Beta) Pro" || got[2].Price != "£2.99" || got[2].Free {
		t.Errorf("paid row = %+v", got[2])
	}
}

func TestParseMasSearchEmptyAndCap(t *testing.T) {
	if got := ParseMasSearch("Error: No apps found in the App Store for search term: x\n"); len(got) != 0 {
		t.Errorf("error output parsed as %v", got)
	}
	big := ""
	for i := 0; i < 40; i++ {
		big += "100  App  (1.0)  Free\n"
	}
	if got := ParseMasSearch(big); len(got) != maxMasSearchResults {
		t.Errorf("cap: got %d", len(got))
	}
}

func TestMasSearchBlankTerm(t *testing.T) {
	got, err := MasSearch(context.Background(), "  ")
	if err != nil || got == nil || len(got) != 0 {
		t.Errorf("got %v, %v", got, err)
	}
}
