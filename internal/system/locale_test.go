package system

import "testing"

func TestNormalizeLocale(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{"simple language_region", "en_US", "en-US"},
		{"different region", "fr_FR", "fr-FR"},
		{"trims surrounding whitespace and newline", "  ja_JP\n", "ja-JP"},
		{"drops an @ variant suffix", "en_US@currency=USD", "en-US"},
		{"drops an @ suffix with no trailing space", "de_DE@collation=phonebook", "de-DE"},
		{"language only, no region", "en", "en"},
		{"multi-segment script+region tag", "zh_Hans_CN", "zh-Hans-CN"},
		{"empty input", "", ""},
		{"whitespace-only input", "   ", ""},
		{"only an @ suffix leaves nothing", "@calendar=chinese", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := normalizeLocale(c.in)
			if got != c.want {
				t.Errorf("normalizeLocale(%q) = %q, want %q", c.in, got, c.want)
			}
		})
	}
}

func TestLocaleFromEnv(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
		want string
	}{
		{"LANG with a charset", map[string]string{"LANG": "en_GB.UTF-8"}, "en-GB"},
		{"charset and variant", map[string]string{"LANG": "de_DE.UTF-8@euro"}, "de-DE"},
		{"LC_ALL wins over LANG", map[string]string{"LC_ALL": "fr_FR.UTF-8", "LANG": "en_US.UTF-8"}, "fr-FR"},
		{"LC_MESSAGES wins over LANG", map[string]string{"LC_MESSAGES": "ko_KR.UTF-8", "LANG": "en_US.UTF-8"}, "ko-KR"},
		{"C means no preference", map[string]string{"LANG": "C.UTF-8"}, ""},
		{"POSIX means no preference", map[string]string{"LC_ALL": "POSIX", "LANG": "en_US.UTF-8"}, ""},
		{"nothing set", nil, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := localeFromEnv(func(k string) string { return c.env[k] }); got != c.want {
				t.Errorf("localeFromEnv(%v) = %q, want %q", c.env, got, c.want)
			}
		})
	}
}
