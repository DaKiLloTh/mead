package brew

import (
	"context"
	"slices"
	"testing"
)

func TestFormulaeProviding(t *testing.T) {
	const list = `ex-vi:edit ex vedit vi view
imagemagick-full:compare convert display
imagemagick(7.1.2):compare convert display
imagemagick@6:compare convert display
macvim:gvim vi vim
vim:ex vi view vim vimdiff
wget:wget

not a line
`
	cases := []struct {
		command string
		want    []string
	}{
		{"convert", []string{"imagemagick", "imagemagick-full", "imagemagick@6"}},
		{"CONVERT", []string{"imagemagick", "imagemagick-full", "imagemagick@6"}},
		{"vi", []string{"vim", "ex-vi", "macvim"}},
		{"vim", []string{"macvim"}}, // vim itself is in the normal results
		{"conv", []string{}},
		{"wget", []string{}},
		{"notarealcommand", []string{}},
	}
	for _, tc := range cases {
		if got := formulaeProviding(list, tc.command); !slices.Equal(got, tc.want) {
			t.Errorf("%s: got %q, want %q", tc.command, got, tc.want)
		}
	}
}

func TestProvidersSkipsWhatCannotBeACommand(t *testing.T) {
	for _, q := range []string{"", "  ", "image tools"} {
		got, err := Providers(context.Background(), q)
		if err != nil || len(got) != 0 {
			t.Errorf("%q: got %v, %v", q, got, err)
		}
	}
}
